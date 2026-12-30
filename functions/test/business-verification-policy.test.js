import test from "node:test";
import assert from "node:assert/strict";
import { isVerificationBadgeEligible } from "../src/business-verification-policy.js";

const valid = () => ({
  business: {
    businessId: "biz-1",
    ownerId: "owner-1",
    status: "approved",
    verificationStatus: "approved"
  },
  expectedPayment: {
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

test("badge eligibility requires approved listing, approved review and matching confirmed payment", () => {
  assert.equal(isVerificationBadgeEligible(valid()), true);
});

for (const [label, mutate] of [
  ["unapproved listing", x => { x.business.status = "pending"; }],
  ["rejected listing", x => { x.business.status = "rejected"; }],
  ["suspended business", x => { x.business.suspendedAt = new Date(); }],
  ["deleted business", x => { x.business.deletedAt = new Date(); }],
  ["verification not approved", x => { x.business.verificationStatus = "pending"; }],
  ["payment not confirmed", x => { x.payment.status = "pending"; }],
  ["wrong payment purpose", x => { x.payment.purpose = "subscription"; }],
  ["wrong business", x => { x.payment.businessId = "biz-other"; }],
  ["wrong owner", x => { x.payment.ownerId = "owner-other"; }],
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
  assert.equal(isVerificationBadgeEligible({}), false);
  assert.equal(isVerificationBadgeEligible({ business: valid().business }), false);
  assert.equal(isVerificationBadgeEligible({ payment: valid().payment, expectedPayment: valid().expectedPayment }), false);
});

test("badge rejects invalid server-created payment request values", () => {
  const amount = valid();
  amount.expectedPayment.amountMinor = 0;
  assert.equal(isVerificationBadgeEligible(amount), false);

  const currency = valid();
  currency.expectedPayment.currency = "US";
  assert.equal(isVerificationBadgeEligible(currency), false);

  const reference = valid();
  reference.expectedPayment.providerReference = "";
  assert.equal(isVerificationBadgeEligible(reference), false);
});
