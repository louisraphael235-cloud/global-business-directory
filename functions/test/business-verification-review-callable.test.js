import test from "node:test";
import assert from "node:assert/strict";
import { createReviewBusinessVerificationHandler } from "../src/business-verification-review-callable.js";

const ADMIN = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
function fixture(seed = {}) {
  const docs = new Map(Object.entries(seed)); let id = 0;
  const firestore = {
    collection(name) { return { doc(key) { const value = key || "generated-" + (++id); return { key: name + "/" + value }; } }; },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async get(ref) { const value = docs.get(ref.key); return { exists: value !== undefined, data: () => value }; },
        update(ref, value) { writes.push(["update", ref.key, value]); },
        create(ref, value) { writes.push(["create", ref.key, value]); }
      };
      await callback(tx);
      for (const [kind, key, value] of writes) {
        if (kind === "update") docs.set(key, { ...docs.get(key), ...value });
        else if (kind === "create") docs.set(key, value);
      }
    }
  };
  return { docs, firestore };
}
const make = f => createReviewBusinessVerificationHandler({
  firestore: f.firestore, FieldValue: { serverTimestamp: () => "SERVER_TIME" }, HttpsError: FakeHttpsError
});
const app = { businessId: "biz-1", ownerId: "owner-1", status: "pending", application: { evidenceTypes: ["registration"] } };

test("only the designated Admin may decide a business verification application", async () => {
  const f = fixture({ "businessVerificationApplications/biz-1": app });
  await assert.rejects(make(f)({ auth: { uid: "member" }, data: { businessId: "biz-1", decision: "approved" } }), e => e.code === "permission-denied");
  assert.equal(f.docs.get("businessVerificationApplications/biz-1").status, "pending");
});

test("approval updates application and creates private event and Admin activity atomically", async () => {
  const f = fixture({ "businessVerificationApplications/biz-1": app });
  const result = await make(f)({ auth: { uid: ADMIN, token: { email: "admin@example.test" } }, data: { businessId: "biz-1", decision: "approved" } });
  assert.equal(result.status, "approved");
  assert.equal(result.badgeIssued, false);
  assert.equal(f.docs.get("businessVerificationApplications/biz-1").reviewedBy, ADMIN);
  assert.equal([...f.docs.keys()].some(k => k.startsWith("publicVerificationStatus/")), false);
  assert.equal([...f.docs.keys()].some(k => k.startsWith("businesses/")), false);
  assert.equal([...f.docs.keys()].some(k => k.startsWith("publicBusinesses/")), false);
  assert.equal([...f.docs.keys()].some(k => k.startsWith("businessVerificationPayments/")), false);
  assert.ok([...f.docs.keys()].some(k => k.startsWith("businessVerificationEvents/")));
  assert.ok([...f.docs.keys()].some(k => k.startsWith("adminActivity/")));
  const notice = [...f.docs.entries()].find(([k]) => k.startsWith("notifications/"))?.[1];
  assert.equal(notice?.recipientUid, "owner-1");
  assert.equal(notice?.type, "business_verification");
  assert.equal(notice?.status, "approved");
  assert.match(notice?.message || "", /initial review/i);
});

test("rejection and more-information decisions require an audit note", async () => {
  for (const decision of ["rejected", "more_info"]) {
    const f = fixture({ "businessVerificationApplications/biz-1": app });
    await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { businessId: "biz-1", decision } }), e => e.code === "invalid-argument");
  }
});

test("does not allow a second decision after approval or rejection", async () => {
  for (const status of ["approved", "rejected"]) {
    const f = fixture({ "businessVerificationApplications/biz-1": { ...app, status } });
    await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { businessId: "biz-1", decision: "approved" } }), e => e.code === "failed-precondition");
  }
});

test("valid more-information decision records note and allows later resubmitted review", async () => {
  const f = fixture({ "businessVerificationApplications/biz-1": app });
  await make(f)({ auth: { uid: ADMIN }, data: { businessId: "biz-1", decision: "more_info", adminNote: "Please provide the registration document." } });
  assert.equal(f.docs.get("businessVerificationApplications/biz-1").status, "more_info");
  assert.equal(f.docs.get("businessVerificationApplications/biz-1").adminNote, "Please provide the registration document.");
  const second = await make(f)({ auth: { uid: ADMIN }, data: { businessId: "biz-1", decision: "approved" } });
  assert.equal(second.status, "approved");
});

test("rejects malformed requests and inconsistent application records", async () => {
  const f = fixture({ "businessVerificationApplications/biz-1": { ...app, businessId: "other" } });
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { businessId: "biz-1", decision: "approved", extra: true } }), e => e.code === "invalid-argument");
  await assert.rejects(make(f)({ auth: { uid: ADMIN }, data: { businessId: "biz-1", decision: "approved" } }), e => e.code === "failed-precondition");
});
