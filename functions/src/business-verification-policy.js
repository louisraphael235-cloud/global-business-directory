/**
 * Pure, fail-closed verification badge eligibility policy.
 *
 * businessId is the Firestore document ID, not a field assumed to exist in
 * the business document. All records and expectedPayment must be loaded or
 * created by trusted server code; never pass browser-supplied payment data.
 *
 * This module does not perform database writes, process webhooks, or grant badges.
 */
export function isVerificationBadgeEligible({ businessId, business, payment, expectedPayment } = {}) {
  if (typeof businessId !== "string" || businessId.length === 0) return false;
  if (!business || !payment || !expectedPayment) return false;

  if (business.status !== "approved") return false;
  if (business.verificationStatus !== "approved") return false;
  if (business.deletedAt || business.suspendedAt) return false;
  if (typeof business.ownerId !== "string" || business.ownerId.length === 0) return false;

  // Bind both provider payment and server-created request to the exact listing and owner.
  if (expectedPayment.businessId !== businessId || expectedPayment.ownerId !== business.ownerId) return false;
  if (payment.businessId !== businessId || payment.ownerId !== business.ownerId) return false;
  if (payment.status !== "confirmed" || payment.purpose !== "business_verification") return false;

  // Compare against the server-created request, never a client-supplied amount.
  if (!Number.isSafeInteger(expectedPayment.amountMinor) || expectedPayment.amountMinor <= 0) return false;
  if (payment.amountMinor !== expectedPayment.amountMinor) return false;
  if (typeof expectedPayment.currency !== "string" || !/^[A-Z]{3}$/.test(expectedPayment.currency)) return false;
  if (payment.currency !== expectedPayment.currency) return false;

  if (typeof expectedPayment.providerReference !== "string" || expectedPayment.providerReference.length === 0) return false;
  if (payment.providerReference !== expectedPayment.providerReference) return false;
  if (payment.refundedAt || payment.disputedAt || payment.reversedAt) return false;

  return true;
}
