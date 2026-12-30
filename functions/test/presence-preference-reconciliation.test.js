import test from "node:test";
import assert from "node:assert/strict";
import { reconcilePresenceForMember } from "../src/presence-preference-reconciliation.js";

function fakeFirestore(rows) {
  const records = {
    "users/A": { blockedUsers: [] },
    "users/M": { blockedUsers: [] },
    "users/Z": { blockedUsers: [] }
  };
  for (const row of rows) records["friendships/" + row.id] = row.data;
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
          const value = records[path];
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

test("preference reconciliation processes active friendships in both member directions, never follows", async () => {
  const rows = [
    { id: "1_A1_M", data: { memberA: "A", memberB: "M", status: "active" } },
    { id: "1_M1_Z", data: { memberA: "M", memberB: "Z", status: "active" } },
    { id: "1_D1_M", data: { memberA: "D", memberB: "M", status: "deleted" } },
    { id: "1_E1_F", data: { memberA: "E", memberB: "F", status: "active" } }
  ];
  const firestore = fakeFirestore(rows);
  const realtime = fakeRealtime({ M: { showOnlineStatus: false } });
  const result = await reconcilePresenceForMember({ firestore, realtime, uid: "M" });
  assert.deepEqual(result, { uid: "M", friendshipsProcessed: 2 });
  assert.equal(realtime.updates.length, 4);
  const grants = realtime.updates.filter(update => update["presenceAccess/A/M"] !== undefined || update["presenceAccess/M/Z"] !== undefined);
  assert.deepEqual(grants, [
    { "presenceAccess/M/Z": true, "presenceAccess/Z/M": null },
    { "presenceAccess/A/M": null, "presenceAccess/M/A": true }
  ]);
});

test("invalid member UID is rejected before database access", async () => {
  await assert.rejects(
    reconcilePresenceForMember({ firestore: {}, realtime: {}, uid: "bad/uid" }),
    TypeError
  );
});
