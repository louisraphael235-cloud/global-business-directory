import test from "node:test";
import assert from "node:assert/strict";
import { createCallRepository } from "./repository.mjs";

function fake() {
  const calls = [];
  const sdk = {
    collection: (...args) => ({ kind: "collection", args }),
    doc: (...args) => ({ kind: "doc", args }),
    query: (...args) => ({ kind: "query", args }),
    where: (...args) => ({ kind: "where", args }),
    onSnapshot: (ref, next, error) => { calls.push(["watch", ref]); return () => {}; },
    addDoc: async (ref, data) => { calls.push(["add", ref, data]); return { id: "call-new" }; },
    setDoc: async (ref, data) => { calls.push(["set", ref, data]); },
    getDoc: async ref => ({
      id: ref.args.at(-1),
      exists: () => true,
      data: () => ({ callerId: "u1", calleeId: "u2", participants: ["u1", "u2"], status: "ringing", callType: "voice" })
    }),
    updateDoc: async (ref, patch) => { calls.push(["update", ref, patch]); },
    serverTimestamp: () => ({ serverTime: true })
  };
  return { sdk, calls, repo: createCallRepository({ db: "db", sdk }) };
}

test("creates a ringing call with the exact deployed document fields", async () => {
  const { repo, calls } = fake();
  const ref = await repo.createCall({
    conversationId: "c1", calleeId: "u2", calleeName: "Other",
    participants: ["u1", "u2"], callType: "video"
  }, { uid: "u1", displayName: "Caller" });
  assert.equal(ref.id, "call-new");
  const payload = calls[0][2];
  assert.deepEqual(Object.keys(payload).sort(), [
    "conversationId", "callerId", "calleeId", "callerName", "calleeName",
    "participants", "callType", "status", "createdAt"
  ].sort());
  assert.equal(payload.status, "ringing");
  assert.deepEqual(payload.participants, ["u1", "u2"]);
});

test("rejects malformed or self-directed call requests before Firestore writes", async () => {
  const { repo, calls } = fake();
  await assert.rejects(repo.createCall({ conversationId: "c1", calleeId: "u1", participants: ["u1", "u1"], callType: "voice" }, { uid: "u1" }), /own account/);
  await assert.rejects(repo.createCall({ conversationId: "c1", calleeId: "u2", participants: ["u1", "u3"], callType: "voice" }, { uid: "u1" }), /exactly the caller and recipient/);
  assert.equal(calls.length, 0);
});

test("watches only call documents involving the signed-in member", () => {
  const { repo, calls } = fake();
  repo.watchMemberCalls("u1", () => {});
  assert.equal(calls[0][1].kind, "query");
  assert.deepEqual(calls[0][1].args[1].args, ["participants", "array-contains", "u1"]);
});

test("accepts a ringing call only for the callee and writes acceptedAt", async () => {
  const { repo, calls } = fake();
  await repo.acceptCall("call-1", "u2");
  const patch = calls.find(x => x[0] === "update")[2];
  assert.deepEqual(Object.keys(patch).sort(), ["status", "acceptedAt", "updatedAt"].sort());
  assert.equal(patch.status, "accepted");
  await assert.rejects(repo.acceptCall("call-1", "u1"), /Only the recipient/);
});

test("writes fixed offer and answer documents using the allowed signal shape", async () => {
  const { repo, calls } = fake();
  await repo.writeSignal("call-1", { uid: "u1" }, "u2", "offer", { type: "offer", sdp: "sdp" }, { fixedId: "offer" });
  const write = calls.find(x => x[0] === "set");
  assert.deepEqual(write[1].args.slice(1), ["calls", "call-1", "signaling", "offer"]);
  assert.deepEqual(Object.keys(write[2]).sort(), ["senderId", "recipientId", "kind", "payload", "createdAt"].sort());
});

test("rejects signals to nonparticipants and unsupported signal kinds", async () => {
  const { repo } = fake();
  await assert.rejects(repo.writeSignal("call-1", { uid: "u1" }, "u9", "ice", { candidate: "x" }), /not in this call/);
  await assert.rejects(repo.writeSignal("call-1", { uid: "u1" }, "u2", "screen-share", { sdp: "x" }), /Unsupported call signaling kind/);
});

test("allows video upgrade only for an accepted call", async () => {
  const { repo } = fake();
  await assert.rejects(repo.upgradeToVideo("call-1", "u1"), /accepted call/);
});

test("rejects a ringing call only for the callee", async () => {
  const { repo, calls } = fake();
  await repo.rejectCall("call-1", "u2");
  const patch = calls.find(x => x[0] === "update")[2];
  assert.equal(patch.status, "rejected");
  assert.deepEqual(Object.keys(patch).sort(), ["status", "updatedAt"].sort());
  await assert.rejects(repo.rejectCall("call-1", "u1"), /Only the recipient/);
});

test("ends an active call for either participant", async () => {
  const { repo, calls } = fake();
  await repo.endCall("call-1", "u1");
  const patch = calls.find(x => x[0] === "update")[2];
  assert.equal(patch.status, "ended");
  assert.deepEqual(Object.keys(patch).sort(), ["status", "updatedAt"].sort());
});

test("rejects attempts to end an already finished call", async () => {
  const { sdk } = fake();
  sdk.getDoc = async ref => ({
    id: ref.args.at(-1), exists: () => true,
    data: () => ({ callerId: "u1", calleeId: "u2", participants: ["u1", "u2"], status: "rejected", callType: "voice" })
  });
  const repo = createCallRepository({ db: "db", sdk });
  await assert.rejects(repo.endCall("call-1", "u1"), /already finished/);
});
