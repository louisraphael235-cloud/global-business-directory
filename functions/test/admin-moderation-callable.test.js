import test from "node:test";
import assert from "node:assert/strict";
import { createAdminModerationHandler } from "../src/admin-moderation-callable.js";

const ADMIN = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
function fixture(seed = {}) {
  const docs = new Map(Object.entries(seed));
  let id = 0;
  const firestore = {
    collection(name) {
      return { doc(key) { const idValue = key || "generated-" + (++id); return { id: idValue, key: name + "/" + idValue }; } };
    },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async get(ref) {
          const value = docs.get(ref.key);
          return { exists: value !== undefined, get: key => value?.[key] };
        },
        update(ref, value) { writes.push(["update", ref.key, value]); },
        set(ref, value, options) { writes.push(["set", ref.key, value, options]); },
        create(ref, value) { writes.push(["create", ref.key, value]); }
      };
      await callback(tx);
      for (const [kind, key, value] of writes) {
        if (kind === "update") docs.set(key, { ...docs.get(key), ...value });
        else if (kind === "set") docs.set(key, { ...(docs.get(key) || {}), ...value });
        else docs.set(key, value);
      }
    }
  };
  return { docs, firestore };
}
const make = f => createAdminModerationHandler({ firestore: f.firestore, FieldValue: { serverTimestamp: () => "SERVER_TIME" }, HttpsError: FakeHttpsError });

test("rejects callers who are not the designated administrator", async () => {
  const f = fixture();
  await assert.rejects(make(f)({ auth: { uid: "not-admin" }, data: { action: "business-status", targetId: "b1", status: "approved" } }), e => e.code === "permission-denied");
});

test("updates pending business and creates audit record in same transaction", async () => {
  const f = fixture({ "businesses/b1": { status: "pending", businessName: "Example" } });
  await make(f)({ auth: { uid: ADMIN, token: { email: "admin@example.test" } }, data: { action: "business-status", targetId: "b1", status: "approved" } });
  assert.equal(f.docs.get("businesses/b1").status, "approved");
  const audit = [...f.docs.entries()].find(([key]) => key.startsWith("adminActivity/"))?.[1];
  assert.equal(audit.adminUid, ADMIN);
  assert.equal(audit.details, "b1 · approved");
});

test("refuses a second decision after a business is no longer pending", async () => {
  const f = fixture({ "businesses/b1": { status: "approved" } });
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { action: "business-status", targetId: "b1", status: "rejected" } }), e => e.code === "failed-precondition");
});

test("support report updates reject unknown statuses", async () => {
  const f = fixture({ "supportReports/r1": { subject: "Help", status: "New" } });
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { action: "support-report-update", targetId: "r1", status: "Closed", adminNote: "" } }), e => e.code === "invalid-argument");
  assert.equal(f.docs.get("supportReports/r1").status, "New");
});

test("account access block requires a matching account-deletion report", async () => {
  const f = fixture({ "supportReports/r1": { subject: "Account deletion request", reporterUid: "member-1", status: "New" } });
  await make(f)({ auth: { uid: ADMIN }, data: { action: "block-deletion-account", targetId: "r1", targetUid: "member-1" } });
  assert.equal(f.docs.get("accountControls/member-1").status, "disabled");
  assert.equal(f.docs.get("supportReports/r1").status, "Reviewing");
  assert.ok([...f.docs.keys()].some(key => key.startsWith("adminActivity/")));
});
