/**
 * Pure validation for a business-verification application draft.
 *
 * Accepts metadata only. It deliberately rejects unexpected fields so callers
 * cannot accidentally pass file bytes, identity-document contents, payment
 * claims, reviewer decisions, or badge flags through this contract.
 * This module does not persist data or authorize submission.
 */
const ALLOWED_BUSINESS_TYPES = new Set([
  "Registered company",
  "Sole proprietor",
  "Partnership",
  "Non-profit organization",
  "Other / locally recognized form"
]);

const ALLOWED_EVIDENCE_TYPES = new Set([
  "business_registration",
  "business_address",
  "representative_authorization",
  "business_identity"
]);

const FIELD_LIMITS = {
  legalName: 160,
  tradingName: 160,
  registrationCountry: 100,
  registrationNumber: 100,
  representativeName: 160,
  representativeRole: 120,
  representativeEmail: 254,
  representativePhone: 32,
  operatingCountry: 100,
  city: 120,
  businessAddress: 500,
  additionalNotes: 2000
};

const ALLOWED_FIELDS = new Set([
  ...Object.keys(FIELD_LIMITS),
  "businessType",
  "website",
  "evidenceTypes"
]);

function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function validateVerificationApplicationDraft(input) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, errors: ["invalid_payload"], normalized: null };
  }

  for (const key of Object.keys(input)) {
    if (!ALLOWED_FIELDS.has(key)) errors.push("unexpected_field:" + key);
  }

  const normalized = {};
  normalized.businessType = cleanString(input.businessType);
  for (const [field, maxLength] of Object.entries(FIELD_LIMITS)) {
    const value = cleanString(input[field]);
    if (value.length > maxLength) errors.push("too_long:" + field);
    normalized[field] = value;
  }

  for (const field of [
    "legalName", "registrationCountry", "registrationNumber",
    "businessType", "representativeName", "representativeRole",
    "representativeEmail", "representativePhone",
    "operatingCountry", "city", "businessAddress"
  ]) {
    if (!normalized[field]) errors.push("required:" + field);
  }

  if (input.businessType && !ALLOWED_BUSINESS_TYPES.has(input.businessType)) {
    errors.push("invalid:businessType");
  }

  if (normalized.representativeEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.representativeEmail)) {
    errors.push("invalid:representativeEmail");
  }

  if (normalized.representativePhone) {
    const digits = normalized.representativePhone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 20) errors.push("invalid:representativePhone");
  }

  normalized.website = cleanString(input.website);
  if (normalized.website) {
    try {
      const url = new URL(normalized.website);
      if (url.protocol !== "https:" || !url.hostname.includes(".")) {
        errors.push("invalid:website");
      }
    } catch {
      errors.push("invalid:website");
    }
  }

  const evidenceTypes = input.evidenceTypes === undefined ? [] : input.evidenceTypes;
  if (!Array.isArray(evidenceTypes) || evidenceTypes.length > ALLOWED_EVIDENCE_TYPES.size) {
    errors.push("invalid:evidenceTypes");
    normalized.evidenceTypes = [];
  } else {
    normalized.evidenceTypes = [...new Set(evidenceTypes)];
    if (normalized.evidenceTypes.length !== evidenceTypes.length ||
        normalized.evidenceTypes.some(type => !ALLOWED_EVIDENCE_TYPES.has(type))) {
      errors.push("invalid:evidenceTypes");
    }
  }

  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    normalized: errors.length === 0 ? normalized : null
  };
}
