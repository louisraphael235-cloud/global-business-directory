import test from "node:test";
import assert from "node:assert/strict";
import { reconcilePresencePair } from "../src/presence-reconciliation.js";

function fakeFirestore(seed) {
  return {
    doc(path) {
      return {
        async get() {
          const value = seed[path];
          return {
            exists: value !== undefined,
            data: () => value,
            get: key => value?.[key]
          };
        }
      };
    }
  };
}

function fakeRealtime(settings = {}, onUpdate = () => {}) {
  const updates = [];
  return {
    updates,
    realtime: {
      ref(path) {
        if (path) {
          return {
            async get() {
              const value = settings[path.replace("presenceSettings/", "")];
              return {
                exists: () => value !== undefined,
                val: () => value
              };
            }
          };
        }
        return { update: async value => { updates.push(value); await onUpdate(value, updates.length); } };
      }
    }
  };
}

function activeSeed() {
  return {
    "friendships/1_A1_B": { memberA: "A", memberB: "B", status: "active" },
    "users/A": { blockedUsers: [] },
    "users/B": { blockedUsers: [] }
  };
}

test("reconciliation creates both directional grants for an active eligible friendship", async () => {
  const { realtime, updates } = fakeRealtime();
  const result = await reconcilePresencePair({
    firestore: fakeFirestore(activeSeed()), realtime, leftUid: "A", rightUid: "B"
  });
  assert.deepEqual(result, {
    pairId: "1_A1_B", eligible: true, viewerAToB: true, viewerBToA: true, revalidated: true
  });
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[0], {
    "presenceAccess/A/B": true,
    "presenceAccess/B/A": true
  });
  assert.deepEqual(updates[1], updates[0]);
});

test("target opt-out removes only the grant that would expose that target", async () => {
  const { realtime, updates } = fakeRealtime({
    B: { showOnlineStatus: false }
  });
  const result = await reconcilePresencePair({
    firestore: fakeFirestore(activeSeed()), realtime, leftUid: "A", rightUid: "B"
  });
  assert.equal(result.viewerAToB, false);
  assert.equal(result.viewerBToA, true);
  assert.deepEqual(updates[0], {
    "presenceAccess/A/B": null,
    "presenceAccess/B/A": true
  });
});

test("one-sided block revokes both directions", async () => {
  const seed = activeSeed();
  seed["users/B"].blockedUsers = ["A"];
  const { realtime, updates } = fakeRealtime();
  const result = await reconcilePresencePair({
    firestore: fakeFirestore(seed), realtime, leftUid: "A", rightUid: "B"
  });
  assert.equal(result.eligible, false);
  assert.deepEqual(updates[0], {
    "presenceAccess/A/B": null,
    "presenceAccess/B/A": null
  });
});

test("missing friendship, missing user or inactive account revokes both grants", async () => {
  const variants = [
    seed => { delete seed["friendships/1_A1_B"]; },
    seed => { delete seed["users/A"]; },
    seed => { seed["accountControls/B"] = { status: "suspended" }; }
  ];
  for (const mutate of variants) {
    const seed = activeSeed();
    mutate(seed);
    const { realtime, updates } = fakeRealtime();
    const result = await reconcilePresencePair({
      firestore: fakeFirestore(seed), realtime, leftUid: "A", rightUid: "B"
    });
    assert.equal(result.eligible, false);
    assert.deepEqual(updates[0], {
      "presenceAccess/A/B": null,
      "presenceAccess/B/A": null
    });
  }
});

test("reconciliation is idempotent for unchanged authoritative state", async () => {
  const { realtime, updates } = fakeRealtime();
  const args = {
    firestore: fakeFirestore(activeSeed()), realtime, leftUid: "A", rightUid: "B"
  };
  await reconcilePresencePair(args);
  await reconcilePresencePair(args);
  assert.equal(updates.length, 4);
  assert.deepEqual(updates[0], updates[1]);
  assert.deepEqual(updates[2], updates[3]);
  assert.deepEqual(updates[0], updates[2]);
});

test("invalid identical pair is rejected before database access", async () => {
  const { realtime } = fakeRealtime();
  await assert.rejects(
    reconcilePresencePair({ firestore: fakeFirestore(activeSeed()), realtime, leftUid: "A", rightUid: "A" }),
    TypeError
  );
});

test("a block committed during the initial grant write is caught by post-write revalidation", async () => {
  const seed = activeSeed();
  const { realtime, updates } = fakeRealtime({}, async (_value, count) => {
    if (count === 1) seed["users/B"].blockedUsers = ["A"];
  });
  const result = await reconcilePresencePair({
    firestore: fakeFirestore(seed), realtime, leftUid: "A", rightUid: "B"
  });
  assert.equal(result.eligible, false);
  assert.equal(result.revokedAfterRevalidation, true);
  assert.deepEqual(updates[1], {
    "presenceAccess/A/B": null,
    "presenceAccess/B/A": null
  });
});
