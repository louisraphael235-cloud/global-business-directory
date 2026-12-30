import test from "node:test";
import assert from "node:assert/strict";
import { isVerificationBadgeEligible } from "../src/business-verification-policy.js";

const valid = () => ({
  businessId: "biz-1",
  business: {
    ownerId: "owner-1",
    status: "approved",
    verificationStatus: "approved"
  },
  expectedPayment: {
    businessId: "biz-1",
    ownerId: "owner-1",
    amountMinor: 2500,
    currency: "USD",
    providerReference: "provider-ref-1"
  },
  payment: {
    businessId: "biz-1",
    ownerId: "owner-1",
    purpose: "business_verification",
    status: "confirmed",
    amountMinor: 2500,
    currency: "USD",
    providerReference: "provider-ref-1"
  }
});

test("badge eligibility requires approved listing, review and matching confirmed payment", () => {
  assert.equal(isVerificationBadgeEligible(valid()), true);
});

for (const [label, mutate] of [
  ["missing Firestore business document ID", x => { x.businessId = ""; }],
  ["unapproved listing", x => { x.business.status = "pending"; }],
  ["rejected listing", x => { x.business.status = "rejected"; }],
  ["suspended business", x => { x.business.suspendedAt = new Date(); }],
  ["deleted business", x => { x.business.deletedAt = new Date(); }],
  ["verification not approved", x => { x.business.verificationStatus = "pending"; }],
  ["missing business owner", x => { delete x.business.ownerId; }],
  ["payment not confirmed", x => { x.payment.status = "pending"; }],
  ["wrong payment purpose", x => { x.payment.purpose = "subscription"; }],
  ["payment for another business", x => { x.payment.businessId = "biz-other"; }],
  ["payment for another owner", x => { x.payment.ownerId = "owner-other"; }],
  ["request for another business", x => { x.expectedPayment.businessId = "biz-other"; }],
  ["request for another owner", x => { x.expectedPayment.ownerId = "owner-other"; }],
  ["wrong amount", x => { x.payment.amountMinor = 2499; }],
  ["wrong currency", x => { x.payment.currency = "CAD"; }],
  ["wrong provider reference", x => { x.payment.providerReference = "forged-ref"; }],
  ["refunded payment", x => { x.payment.refundedAt = new Date(); }],
  ["disputed payment", x => { x.payment.disputedAt = new Date(); }],
  ["reversed payment", x => { x.payment.reversedAt = new Date(); }]
]) {
  test(`badge is denied for ${label}`, () => {
    const input = valid();
    mutate(input);
    assert.equal(isVerificationBadgeEligible(input), false);
  });
}

test("badge fails closed when any authoritative record is missing", () => {
  const input = valid();
  assert.equal(isVerificationBadgeEligible({}), false);
  assert.equal(isVerificationBadgeEligible({ business: input.business, payment: input.payment, expectedPayment: input.expectedPayment }), false);
  assert.equal(isVerificationBadgeEligible({ ...input, payment: null }), false);
  assert.equal(isVerificationBadgeEligible({ ...input, expectedPayment: null }), false);
});

test("badge rejects invalid server-created payment request values", () => {
  for (const [field, value] of [
    ["amountMinor", 0],
    ["amountMinor", Number.MAX_SAFE_INTEGER + 1],
    ["currency", "US"],
    ["currency", "usd"],
    ["providerReference", ""]
  ]) {
    const input = valid();
    input.expectedPayment[field] = value;
    assert.equal(isVerificationBadgeEligible(input), false, field + " should fail closed");
  }
});
