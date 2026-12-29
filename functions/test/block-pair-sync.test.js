import test from "node:test";
import assert from "node:assert/strict";
import { syncPairFromCurrentDocuments } from "../src/block-pair-sync.js";

function fakeFirestore(users) {
  const writes = [];
  const deletes = [];
  const firestore = {
    collection(name) {
      return {
        doc(id) {
          return { name, id };
        }
      };
    },
    async runTransaction(callback) {
      const transaction = {
        async get(ref) {
          const data = users[ref.id];
          return {
            exists: data !== undefined,
            get(field) { return data?.[field]; }
          };
        },
        set(ref, value) { writes.push({ ref, value }); },
        delete(ref) { deletes.push(ref); }
      };
      return callback(transaction);
    }
  };
  return { firestore, writes, deletes };
}

test("sync reads both current user documents and writes one canonical pair state", async () => {
  const { firestore, writes } = fakeFirestore({
    A: { blockedUsers: ["B"] },
    B: { blockedUsers: [] }
  });
  const result = await syncPairFromCurrentDocuments(firestore, "A", "B", new Date("2026-12-29T00:00:00Z"));
  assert.equal(result.blocked, true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].value.blocked, true);
  assert.deepEqual(writes[0].value.blockedBy, ["A"]);
  assert.equal(writes[0].value.pairId, "1_A1_B");
});

test("one-sided unblock leaves pair blocked when other user's current list still blocks", async () => {
  const { firestore, writes } = fakeFirestore({
    A: { blockedUsers: [] },
    B: { blockedUsers: ["A"] }
  });
  const result = await syncPairFromCurrentDocuments(firestore, "A", "B");
  assert.equal(result.blocked, true);
  assert.deepEqual(writes[0].value.blockedBy, ["B"]);
});

test("pair becomes unblocked only after both current lists are clear", async () => {
  const { firestore, writes } = fakeFirestore({
    A: { blockedUsers: [] },
    B: { blockedUsers: [] }
  });
  const result = await syncPairFromCurrentDocuments(firestore, "A", "B");
  assert.equal(result.blocked, false);
  assert.deepEqual(writes[0].value.blockedBy, []);
});

test("missing user deletes stale derived pair index", async () => {
  const { firestore, deletes } = fakeFirestore({ A: { blockedUsers: ["B"] } });
  const result = await syncPairFromCurrentDocuments(firestore, "A", "B");
  assert.equal(result.deleted, true);
  assert.equal(deletes.length, 1);
});
