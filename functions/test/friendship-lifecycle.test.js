import test from "node:test";
import assert from "node:assert/strict";
import { acceptFriendRequest, unfriend } from "../src/friendship-lifecycle.js";

function makeFirestore(seed) {
  const docs = structuredClone(seed);
  const writes = [];
  const firestore = {
    doc(path) {
      return {
        path,
        async get() {
          const value = docs[path];
          return { exists: value !== undefined, data: () => value, get: key => value?.[key] };
        }
      };
    },
    async runTransaction(callback) {
      const pending = [];
      const tx = {
        async get(ref) {
          const value = docs[ref.path];
          return { exists: value !== undefined, data: () => value, get: key => value?.[key] };
        },
        set(ref, value) { pending.push({ type: "set", path: ref.path, value }); },
        update(ref, value) { pending.push({ type: "update", path: ref.path, value }); },
        delete(ref) { pending.push({ type: "delete", path: ref.path }); }
      };
      const result = await callback(tx);
      for (const write of pending) {
        writes.push(write);
        if (write.type === "delete") delete docs[write.path];
        else docs[write.path] = { ...(docs[write.path] || {}), ...write.value };
      }
      return result;
    }
  };
  return { firestore, docs, writes };
}

function makeRealtime() {
  const updates = [];
  return { realtime: { ref: () => ({ update: async value => updates.push(value) }) }, updates };
}

const baseSeed = () => ({
  "friendRequests/A_B": { senderUid: "A", recipientUid: "B", status: "pending" },
  "users/A": { blockedUsers: [] },
  "users/B": { blockedUsers: [] }
});
const stamp = () => "SERVER_TIME";

test("acceptance atomically creates one canonical friendship and then grants both directions", async () => {
  const { firestore, docs, writes } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime();
  const result = await acceptFriendRequest({
    firestore, realtime, requestId: "A_B", actorUid: "B", serverTimestamp: stamp
  });
  assert.equal(result.success, true);
  assert.equal(result.pairId, "1_A1_B");
  assert.equal(docs["friendships/1_A1_B"].status, "active");
  assert.equal(docs["friendRequests/A_B"].status, "accepted");
  assert.equal(writes.filter(w => w.path === "friendships/1_A1_B").length, 1);
  assert.deepEqual(updates, [{
    "presenceAccess/B/A": true,
    "presenceAccess/A/B": true
  }]);
});

test("retry of an accepted request repairs grants without creating a second friendship", async () => {
  const seed = baseSeed();
  seed["friendRequests/A_B"].status = "accepted";
  seed["friendships/1_A1_B"] = {
    memberA: "A", memberB: "B", status: "active"
  };
  const { firestore, writes } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  const result = await acceptFriendRequest({
    firestore, realtime, requestId: "A_B", actorUid: "B", serverTimestamp: stamp
  });
  assert.equal(result.grantsSynchronized, true);
  assert.equal(writes.length, 0);
  assert.equal(updates.length, 1);
});

test("either-side block prevents acceptance and creates no grants", async () => {
  const seed = baseSeed();
  seed["users/A"].blockedUsers = ["B"];
  const { firestore, docs } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  await assert.rejects(
    acceptFriendRequest({ firestore, realtime, requestId: "A_B", actorUid: "B", serverTimestamp: stamp }),
    /friend-request-blocked/
  );
  assert.equal(docs["friendships/1_A1_B"], undefined);
  assert.equal(updates.length, 0);
});

test("only the intended recipient can accept", async () => {
  const { firestore } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime();
  await assert.rejects(
    acceptFriendRequest({ firestore, realtime, requestId: "A_B", actorUid: "A", serverTimestamp: stamp }),
    /friend-request-not-authorized/
  );
  assert.equal(updates.length, 0);
});

test("unfriend revokes both grants before deleting the friendship", async () => {
  const seed = baseSeed();
  seed["friendships/1_A1_B"] = { memberA: "A", memberB: "B", status: "active" };
  const { firestore, docs } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  const result = await unfriend({ firestore, realtime, actorUid: "A", targetUid: "B" });
  assert.equal(result.grantsRevoked, true);
  assert.deepEqual(updates, [{
    "presenceAccess/A/B": null,
    "presenceAccess/B/A": null
  }]);
  assert.equal(docs["friendships/1_A1_B"], undefined);
});

test("unfriend rejects a nonparticipant", async () => {
  const seed = baseSeed();
  seed["friendships/1_A1_B"] = { memberA: "A", memberB: "B", status: "active" };
  const { firestore } = makeFirestore(seed);
  const { realtime } = makeRealtime();
  await assert.rejects(unfriend({ firestore, realtime, actorUid: "C", targetUid: "A" }), /friendship-not-authorized/);
});
