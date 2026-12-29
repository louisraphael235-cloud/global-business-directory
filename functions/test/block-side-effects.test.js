import test from "node:test";
import assert from "node:assert/strict";
import { enforceBlockedPairSideEffects } from "../src/block-side-effects.js";

function fakeFirestore(callRows) {
  const updates = [];
  const firestore = {
    collection(name) {
      assert.equal(name, "calls");
      return {
        where(fieldA, opA, valueA) {
          assert.equal(opA, "==");
          return {
            where(fieldB, opB, valueB) {
              assert.equal(opB, "==");
              return {
                async get() {
                  const docs = callRows
                    .filter(row => row[fieldA] === valueA && row[fieldB] === valueB)
                    .map((row, index) => ({
                      get: key => row[key],
                      ref: { update: async data => updates.push({ id: row.id || index, data }) }
                    }));
                  return { docs };
                }
              };
            }
          };
        }
      };
    }
  };
  return { firestore, updates };
}

test("revokes both presence directions and ends ringing, accepted, or active calls", async () => {
  const rows = [
    { id: "one", callerId: "A", calleeId: "B", status: "ringing" },
    { id: "two", callerId: "B", calleeId: "A", status: "accepted" },
    { id: "five", callerId: "A", calleeId: "B", status: "active" },
    { id: "three", callerId: "A", calleeId: "B", status: "ended" },
    { id: "four", callerId: "A", calleeId: "C", status: "active" }
  ];
  const { firestore, updates } = fakeFirestore(rows);
  const rootUpdates = [];
  const realtime = { ref: () => ({ update: async value => rootUpdates.push(value) }) };

  const result = await enforceBlockedPairSideEffects({
    firestore, realtime, uidA: "A", uidB: "B"
  });

  assert.deepEqual(rootUpdates, [{
    "presenceAccess/A/B": null,
    "presenceAccess/B/A": null
  }]);
  assert.equal(result.presenceGrantsRevoked, 2);
  assert.equal(result.callsEnded, 3);
  assert.equal(updates.length, 3);
  assert.ok(updates.every(item => item.data.status === "ended"));
  assert.ok(updates.every(item => item.data.endedReason === "blocked"));
});

test("rejects missing or identical user IDs", async () => {
  await assert.rejects(
    enforceBlockedPairSideEffects({ firestore: {}, realtime: {}, uidA: "A", uidB: "A" }),
    /two distinct user IDs/
  );
});
