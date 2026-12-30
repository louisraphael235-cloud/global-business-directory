import test from "node:test";
import assert from "node:assert/strict";
import { createSubmitBusinessVerificationHandler } from "../src/business-verification-submit-callable.js";

const OWNER = "owner-1";
class FakeHttpsError extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }
const draft = () => ({
  legalName: "Example Global Services Ltd.", tradingName: "Example Global",
  registrationCountry: "Canada", registrationNumber: "REG-12345",
  businessType: "Registered company", website: "https://example.com",
  representativeName: "Alex Example", representativeRole: "Director",
  representativeEmail: "alex@example.com", representativePhone: "+1 416 555 0100",
  operatingCountry: "Canada", city: "Toronto", businessAddress: "100 Example Street",
  additionalNotes: "", evidenceTypes: ["business_registration"]
});
function fixture(seed = {}) {
  const docs = new Map(Object.entries(seed)); let generated = 0;
  const firestore = {
    collection(name) { return { doc(id) { const key = id || "generated-" + (++generated); return { id: key, key: name + "/" + key }; } }; },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async get(ref) { const value = docs.get(ref.key); return { exists: value !== undefined, get: key => value?.[key] }; },
        set(ref, value) { writes.push(["set", ref.key, value]); },
        create(ref, value) { writes.push(["create", ref.key, value]); }
      };
      await callback(tx);
      for (const [kind, key, value] of writes) {
        if (kind === "create" && docs.has(key)) throw new Error("already exists");
        docs.set(key, kind === "set" ? value : value);
      }
    }
  };
  return { docs, firestore };
}
const make = f => createSubmitBusinessVerificationHandler({
  firestore: f.firestore, FieldValue: { serverTimestamp: () => "SERVER_TIME" }, HttpsError: FakeHttpsError
});
const approvedBusiness = { ownerId: OWNER, status: "approved" };

test("submits a validated application for the authenticated owner and audits it", async () => {
  const f = fixture({ "businesses/b1": approvedBusiness });
  const result = await make(f)({ auth: { uid: OWNER, token: { email: "owner@example.test" } }, data: { businessId: "b1", application: draft() } });
  assert.deepEqual(result, { success: true, businessId: "b1", status: "pending" });
  const app = f.docs.get("businessVerificationApplications/b1");
  assert.equal(app.ownerId, OWNER);
  assert.equal(app.status, "pending");
  assert.equal(app.application.legalName, "Example Global Services Ltd.");
  const events = [...f.docs.entries()].filter(([key]) => key.startsWith("businessVerificationEvents/"));
  assert.equal(events.length, 1);
  assert.equal(events[0][1].eventType, "application_submitted");
  assert.equal(events[0][1].ownerId, OWNER);
  assert.equal([...f.docs.keys()].some(key => key.startsWith("adminActivity/")), false);
});

test("requires authentication and rejects an owner mismatch", async () => {
  const f = fixture({ "businesses/b1": approvedBusiness });
  await assert.rejects(make(f)({ data: { businessId: "b1", application: draft() } }), e => e.code === "unauthenticated");
  await assert.rejects(make(f)({ auth: { uid: "other" }, data: { businessId: "b1", application: draft() } }), e => e.code === "permission-denied");
});

test("requires approved and active business listing", async () => {
  const f = fixture({ "businesses/b1": { ownerId: OWNER, status: "pending" } });
  await assert.rejects(make(f)({ auth: { uid: OWNER }, data: { businessId: "b1", application: draft() } }), e => e.code === "failed-precondition");
});

test("rejects client attempts to set payment, review decision or badge fields", async () => {
  const f = fixture({ "businesses/b1": approvedBusiness });
  const payload = draft(); payload.paymentConfirmed = true;
  await assert.rejects(make(f)({ auth: { uid: OWNER }, data: { businessId: "b1", application: payload } }), e => e.code === "invalid-argument");
  await assert.rejects(make(f)({ auth: { uid: OWNER }, data: { businessId: "b1", application: draft(), verified: true } }), e => e.code === "invalid-argument");
});

test("prevents duplicate pending applications and permits a more-info resubmission", async () => {
  const seed = {
    "businesses/b1": approvedBusiness,
    "businessVerificationApplications/b1": { status: "pending", submissionCount: 1 }
  };
  const f = fixture(seed);
  await assert.rejects(make(f)({ auth: { uid: OWNER }, data: { businessId: "b1", application: draft() } }), e => e.code === "already-exists");
  f.docs.set("businessVerificationApplications/b1", { status: "more_info", submissionCount: 1 });
  const result = await make(f)({ auth: { uid: OWNER }, data: { businessId: "b1", application: draft() } });
  assert.equal(result.status, "pending");
  assert.equal(f.docs.get("businessVerificationApplications/b1").submissionCount, 2);
});
