import test from "node:test";
import assert from "node:assert/strict";
import { reconcilePresenceForMember } from "../src/presence-preference-reconciliation.js";

function fakeFirestore(rows) {
  return {
    collection(name) {
      assert.equal(name, "friendships");
      return {
        where(field, op, uid) {
          assert.equal(op, "==");
          return {
            orderBy() {
              return {
                limit() {
                  return {
                    async get() {
                      const docs = rows.filter(row => row.data[field] === uid)
                        .map(row => ({ id: row.id, data: () => row.data }));
                      return { docs, empty: docs.length === 0, size: docs.length };
                    }
                  };
                }
              };
            }
          };
        }
      };
    },
    doc(path) {
      return {
        async get() {
          const row = rows.find(item => path === "friendships/" + item.id);
          const value = row?.data;
          return { exists: value !== undefined, data: () => value, get: key => value?.[key] };
        }
      };
    }
  };
}

function fakeRealtime(settings = {}) {
  const updates = [];
  return {
    updates,
    ref(path) {
      if (path) {
        return { async get() {
          const value = settings[path.replace("presenceSettings/", "")];
          return { exists: () => value !== undefined, val: () => value };
        }};
      }
      return { async update(value) { updates.push(value); } };
    }
  };
}

test("preference reconciliation processes only active accepted friendships, never follows", async () => {
  const rows = [
    { id: "1_A1_B", data: { memberA: "A", memberB: "B", status: "active" } },
    { id: "1_C1_A", data: { memberA: "C", memberB: "A", status: "active" } },
    { id: "1_A1_D", data: { memberA: "A", memberB: "D", status: "deleted" } },
    { id: "1_E1_F", data: { memberA: "E", memberB: "F", status: "active" } }
  ];
  const firestore = fakeFirestore(rows);
  const realtime = fakeRealtime({ A: { showOnlineStatus: false } });
  const result = await reconcilePresenceForMember({ firestore, realtime, uid: "A" });
  assert.deepEqual(result, { uid: "A", friendshipsProcessed: 2 });
  assert.equal(realtime.updates.length, 4);
  assert.deepEqual(realtime.updates[0], {
    "presenceAccess/A/B": true,
    "presenceAccess/B/A": null
  });
  assert.deepEqual(realtime.updates[2], {
    "presenceAccess/A/C": null,
    "presenceAccess/C/A": true
  });
});

test("invalid member UID is rejected before database access", async () => {
  await assert.rejects(
    reconcilePresenceForMember({ firestore: {}, realtime: {}, uid: "bad/uid" }),
    TypeError
  );
});
