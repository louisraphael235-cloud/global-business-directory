import test from "node:test";
import assert from "node:assert/strict";
import { createGetBusinessVerificationEvidenceUrlHandler } from "../src/business-verification-evidence-url-callable.js";

const ADMIN = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
const OWNER = "owner-1";
const BUSINESS = "biz-1";
const TYPE = "business_registration";
const SLOT = "slot-1";
const KEY = `business-verification/${BUSINESS}/${OWNER}/${TYPE}/${SLOT}`;
class FakeHttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }

function fixture({ app = {}, slot = {}, now = 100000 } = {}) {
  const docs = new Map([
    [`businessVerificationApplications/${BUSINESS}`, {
      businessId: BUSINESS, ownerId: OWNER, status: "pending",
      evidenceFiles: { [TYPE]: { objectKey: KEY, slotId: SLOT } }, ...app
    }],
    [`businessVerificationUploadSlots/${SLOT}`, {
      status: "finalized", objectKey: KEY, ownerUid: OWNER,
      businessId: BUSINESS, evidenceType: TYPE, ...slot
    }]
  ]);
  let urlOptions = null;
  let reads = 0;
  const firestore = {
    collection(name) {
      return { doc(id) { return { key: name + "/" + id, async get() {
        reads++;
        const value = docs.get(name + "/" + id);
        return { exists: value !== undefined, get: key => value?.[key] };
      } }; } };
    }
  };
  const storage = { bucket() { return { file(key) {
    assert.equal(key, KEY);
    return { async getSignedUrl(options) { urlOptions = options; return ["https://signed.example/private-file"]; } };
  } }; } };
  const handler = createGetBusinessVerificationEvidenceUrlHandler({
    firestore, storage, HttpsError: FakeHttpsError, now: () => now
  });
  return { handler, getUrlOptions: () => urlOptions, getReads: () => reads };
}
const call = (handler, uid = ADMIN, data = { businessId: BUSINESS, evidenceType: TYPE }) =>
  handler({ auth: uid ? { uid } : null, data });

test("only designated Admin can request evidence access and non-admin is rejected before reads", async () => {
  const f = fixture();
  await assert.rejects(call(f.handler, "member"), e => e.code === "permission-denied");
  await assert.rejects(call(f.handler, null), e => e.code === "permission-denied");
  assert.equal(f.getReads(), 0);
});

test("returns a 60-second inline read-only signed URL for finalized evidence", async () => {
  const f = fixture();
  const result = await call(f.handler);
  assert.deepEqual(result, {
    success: true, url: "https://signed.example/private-file", expiresAt: 160000
  });
  assert.deepEqual(f.getUrlOptions(), {
    version: "v4", action: "read", expires: 160000, responseDisposition: "inline"
  });
});

test("rejects malformed requests and unsupported evidence categories", async () => {
  const f = fixture();
  await assert.rejects(call(f.handler, ADMIN, { businessId: BUSINESS, evidenceType: TYPE, url: "https://evil" }), e => e.code === "invalid-argument");
  await assert.rejects(call(f.handler, ADMIN, { businessId: "../other", evidenceType: TYPE }), e => e.code === "invalid-argument");
  await assert.rejects(call(f.handler, ADMIN, { businessId: BUSINESS, evidenceType: "passport" }), e => e.code === "invalid-argument");
});

test("does not sign missing, malformed, cross-owner or unfinalized evidence", async () => {
  const cases = [
    { app: { evidenceFiles: {} }, expected: "not-found" },
    { app: { ownerId: "attacker" }, expected: "not-found" },
    { app: { evidenceFiles: { [TYPE]: { objectKey: "business-verification/other/owner-1/business_registration/slot-1", slotId: SLOT } } }, expected: "not-found" },
    { slot: { status: "authorized" }, expected: "failed-precondition" },
    { slot: { ownerUid: "attacker" }, expected: "failed-precondition" },
    { slot: { objectKey: "business-verification/other/owner-1/business_registration/slot-1" }, expected: "failed-precondition" }
  ];
  for (const item of cases) {
    const f = fixture(item);
    await assert.rejects(call(f.handler), e => e.code === item.expected);
    assert.equal(f.getUrlOptions(), null);
  }
});

test("requires an existing, consistently identified verification application", async () => {
  const f = fixture({ app: { businessId: "different-business" } });
  await assert.rejects(call(f.handler), e => e.code === "not-found");
});
