import test from "node:test";
import assert from "node:assert/strict";
import { acceptFriendRequest, unfriend } from "../src/friendship-lifecycle.js";

function makeFirestore(seed) {
  const docs = structuredClone(seed);
  const writes = [];
  const firestore = {
    doc(path) {
      return { path, async get() {
        const value = docs[path];
        return { exists: value !== undefined, data: () => value, get: key => value?.[key] };
      }};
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

function makeRealtime({ fail = false, onUpdate = null, settings = {} } = {}) {
  const updates = [];
  return {
    realtime: {
      ref: path => path ? ({
        get: async () => {
          const value = settings[path.replace("presenceSettings/", "")];
          return { exists: () => value !== undefined, val: () => value };
        }
      }) : ({
        update: async value => {
          updates.push(value);
          if (onUpdate) await onUpdate(value);
          if (fail) throw new Error("rtdb-unavailable");
        }
      })
    },
    updates
  };
}

const baseSeed = () => ({
  "friendRequests/A_B": { senderUid: "A", recipientUid: "B", status: "pending" },
  "users/A": { blockedUsers: [] },
  "users/B": { blockedUsers: [] }
});
const stamp = () => "SERVER_TIME";
const accept = (firestore, realtime, requestId = "A_B", actorUid = "B") =>
  acceptFriendRequest({ firestore, realtime, requestId, actorUid, serverTimestamp: stamp });

test("acceptance atomically creates one canonical friendship and then grants both directions", async () => {
  const { firestore, docs, writes } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime();
  const result = await accept(firestore, realtime);
  assert.equal(result.success, true);
  assert.equal(result.pairId, "1_A1_B");
  assert.equal(docs["friendships/1_A1_B"].status, "active");
  assert.equal(docs["friendRequests/A_B"].status, "accepted");
  assert.equal(writes.filter(w => w.path === "friendships/1_A1_B").length, 1);
  assert.deepEqual(updates, [
    { "presenceAccess/A/B": true, "presenceAccess/B/A": true },
    { "presenceAccess/A/B": true, "presenceAccess/B/A": true }
  ]);
});

test("retry of an accepted request repairs grants without creating a second friendship", async () => {
  const seed = baseSeed();
  seed["friendRequests/A_B"].status = "accepted";
  seed["friendships/1_A1_B"] = { memberA: "A", memberB: "B", status: "active" };
  const { firestore, writes } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  const result = await accept(firestore, realtime);
  assert.equal(result.grantsSynchronized, true);
  assert.equal(writes.length, 0);
  assert.equal(updates.length, 2);
});

test("acceptance respects each member's showOnlineStatus preference", async () => {
  const { firestore } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime({
    settings: { A: { showOnlineStatus: false } }
  });
  const result = await accept(firestore, realtime);
  assert.equal(result.viewerAToB, true);
  assert.equal(result.viewerBToA, false);
  assert.deepEqual(updates, [
    { "presenceAccess/A/B": true, "presenceAccess/B/A": null },
    { "presenceAccess/A/B": true, "presenceAccess/B/A": null }
  ]);
});

test("either-side block prevents acceptance and creates no grants", async () => {
  const seed = baseSeed();
  seed["users/A"].blockedUsers = ["B"];
  const { firestore, docs } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  await assert.rejects(accept(firestore, realtime), /friend-request-blocked/);
  assert.equal(docs["friendships/1_A1_B"], undefined);
  assert.equal(updates.length, 0);
});

test("only the intended recipient can accept", async () => {
  const { firestore } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime();
  await assert.rejects(accept(firestore, realtime, "A_B", "A"), /friend-request-not-authorized/);
  assert.equal(updates.length, 0);
});

test("missing sender or recipient account prevents acceptance", async () => {
  for (const missingPath of ["users/A", "users/B"]) {
    const seed = baseSeed();
    delete seed[missingPath];
    const { firestore, docs } = makeFirestore(seed);
    const { realtime, updates } = makeRealtime();
    await assert.rejects(accept(firestore, realtime), /friend-account-unavailable/);
    assert.equal(docs["friendships/1_A1_B"], undefined);
    assert.equal(updates.length, 0);
  }
});

test("inactive account control on either side prevents acceptance", async () => {
  for (const controlPath of ["accountControls/A", "accountControls/B"]) {
    const seed = baseSeed();
    seed[controlPath] = { status: "suspended" };
    const { firestore, docs } = makeFirestore(seed);
    const { realtime, updates } = makeRealtime();
    await assert.rejects(accept(firestore, realtime), /friend-account-inactive/);
    assert.equal(docs["friendships/1_A1_B"], undefined);
    assert.equal(updates.length, 0);
  }
});

test("malformed request identifiers are rejected before database access", async () => {
  const { firestore } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime();
  await assert.rejects(accept(firestore, realtime, "bad/id"), TypeError);
  await assert.rejects(accept(firestore, realtime, ""), TypeError);
  assert.equal(updates.length, 0);
});

test("RTDB grant failure leaves accepted Firestore state retryable", async () => {
  const { firestore, docs } = makeFirestore(baseSeed());
  const failing = makeRealtime({ fail: true });
  await assert.rejects(accept(firestore, failing.realtime), /rtdb-unavailable/);
  assert.equal(docs["friendRequests/A_B"].status, "accepted");
  assert.equal(docs["friendships/1_A1_B"].status, "active");

  const retry = makeRealtime();
  const result = await accept(firestore, retry.realtime);
  assert.equal(result.grantsSynchronized, true);
  assert.deepEqual(retry.updates, [
    { "presenceAccess/A/B": true, "presenceAccess/B/A": true },
    { "presenceAccess/A/B": true, "presenceAccess/B/A": true }
  ]);
});

test("accepted request without an active friendship cannot recreate friendship or grants", async () => {
  const seed = baseSeed();
  seed["friendRequests/A_B"].status = "accepted";
  const { firestore, docs } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  await assert.rejects(accept(firestore, realtime), /accepted-request-without-active-friendship/);
  assert.equal(docs["friendships/1_A1_B"], undefined);
  assert.equal(updates.length, 0);
});

test("unfriend revokes both grants before deleting the friendship", async () => {
  const seed = baseSeed();
  seed["friendships/1_A1_B"] = { memberA: "A", memberB: "B", status: "active" };
  const { firestore, docs } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  const result = await unfriend({ firestore, realtime, actorUid: "A", targetUid: "B" });
  assert.equal(result.grantsRevoked, true);
  assert.deepEqual(updates, [
    { "presenceAccess/A/B": null, "presenceAccess/B/A": null },
    { "presenceAccess/A/B": null, "presenceAccess/B/A": null }
  ]);
  assert.equal(docs["friendships/1_A1_B"], undefined);
});

test("nonparticipant unfriend is rejected without revoking anyone's grants", async () => {
  const seed = baseSeed();
  seed["friendships/1_A1_C"] = { memberA: "A", memberB: "B", status: "active" };
  const { firestore } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  await assert.rejects(unfriend({ firestore, realtime, actorUid: "C", targetUid: "A" }), /friendship-not-authorized/);
  assert.equal(updates.length, 0);
});

test("block racing after friendship commit is detected and both derived grants are revoked", async () => {
  const { firestore, docs } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime({
    onUpdate: async value => {
      if (Object.values(value).some(entry => entry === true)) docs["users/A"].blockedUsers = ["B"];
    }
  });
  await assert.rejects(accept(firestore, realtime), /friend-request-blocked/);
  assert.deepEqual(updates, [
    { "presenceAccess/A/B": true, "presenceAccess/B/A": true },
    { "presenceAccess/A/B": null, "presenceAccess/B/A": null }
  ]);
});

test("unfriend performs a final idempotent grant revocation after removing friendship", async () => {
  const seed = baseSeed();
  seed["friendships/1_A1_B"] = { memberA: "A", memberB: "B", status: "active" };
  const { firestore, docs } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  await unfriend({ firestore, realtime, actorUid: "A", targetUid: "B" });
  assert.equal(docs["friendships/1_A1_B"], undefined);
  assert.equal(updates.length, 2);
  assert.ok(updates.every(update => update["presenceAccess/A/B"] === null && update["presenceAccess/B/A"] === null));
});


test("account suspension racing after friendship commit revokes both derived grants", async () => {
  const { firestore, docs } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime({
    onUpdate: async value => {
      if (Object.values(value).some(entry => entry === true)) docs["accountControls/B"] = { status: "suspended" };
    }
  });
  await assert.rejects(accept(firestore, realtime), /friend-account-inactive/);
  assert.deepEqual(updates, [
    { "presenceAccess/A/B": true, "presenceAccess/B/A": true },
    { "presenceAccess/A/B": null, "presenceAccess/B/A": null }
  ]);
});

test("friendship removal racing after grant write is detected and grants are revoked", async () => {
  const { firestore, docs } = makeFirestore(baseSeed());
  const { realtime, updates } = makeRealtime({
    onUpdate: async value => {
      if (Object.values(value).some(entry => entry === true)) delete docs["friendships/1_A1_B"];
    }
  });
  await assert.rejects(accept(firestore, realtime), /friendship-no-longer-active/);
  assert.deepEqual(updates, [
    { "presenceAccess/A/B": true, "presenceAccess/B/A": true },
    { "presenceAccess/A/B": null, "presenceAccess/B/A": null }
  ]);
});


test("retry of an accepted friendship after either-side block cannot restore presence grants", async () => {
  const seed = baseSeed();
  seed["friendRequests/A_B"].status = "accepted";
  seed["friendships/1_A1_B"] = { memberA: "A", memberB: "B", status: "active" };
  seed["users/B"].blockedUsers = ["A"];
  const { firestore } = makeFirestore(seed);
  const { realtime, updates } = makeRealtime();
  await assert.rejects(accept(firestore, realtime), /friend-request-blocked/);
  assert.equal(updates.length, 0);
});
