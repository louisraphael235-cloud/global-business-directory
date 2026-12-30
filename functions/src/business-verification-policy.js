/**
 * Pure, fail-closed verification badge eligibility policy.
 *
 * Inputs must be loaded by trusted server code from authoritative records:
 * - business: the private business document
 * - payment: the provider-confirmed payment record
 * - expectedPayment: the server-created payment request for this business
 *
 * This module does not perform database writes, process webhooks, or grant badges.
 */
export function isVerificationBadgeEligible({ business, payment, expectedPayment } = {}) {
  if (!business || !payment || !expectedPayment) return false;

  if (business.status !== "approved") return false;
  if (business.verificationStatus !== "approved") return false;
  if (business.deletedAt || business.suspendedAt) return false;

  if (payment.status !== "confirmed") return false;
  if (payment.purpose !== "business_verification") return false;
  if (payment.businessId !== business.businessId) return false;
  if (payment.ownerId !== business.ownerId) return false;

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
