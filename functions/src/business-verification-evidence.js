/**
 * Pure contract validation for private verification-evidence metadata.
 *
 * This validates metadata only. It does not upload, read, persist, authorize,
 * or expose evidence. Object keys are opaque private-storage keys, never URLs.
 */
export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

const EVIDENCE_TYPES = new Set([
  "business_registration",
  "business_address",
  "representative_authorization",
  "business_identity"
]);

const MIME_BY_EXTENSION = new Map([
  ["pdf", new Set(["application/pdf"])],
  ["jpg", new Set(["image/jpeg"])],
  ["jpeg", new Set(["image/jpeg"])],
  ["png", new Set(["image/png"])],
  ["webp", new Set(["image/webp"])]
]);

const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

export function validatePrivateEvidenceMetadata(input) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, errors: ["invalid_payload"], normalized: null };
  }

  const allowed = new Set([
    "evidenceType", "objectKey", "contentType", "sizeBytes", "sha256"
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) errors.push("unexpected_field:" + key);
  }

  const evidenceType = typeof input.evidenceType === "string"
    ? input.evidenceType.trim() : "";
  if (!EVIDENCE_TYPES.has(evidenceType)) errors.push("invalid:evidenceType");

  const objectKey = typeof input.objectKey === "string"
    ? input.objectKey.trim() : "";
  // Require a server-generated opaque key under the private evidence prefix.
  if (!/^verification-evidence\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{16,128}\.(pdf|jpg|jpeg|png|webp)$/i.test(objectKey)) {
    errors.push("invalid:objectKey");
  }

  const contentType = typeof input.contentType === "string"
    ? input.contentType.trim().toLowerCase() : "";
  const extension = objectKey.includes(".")
    ? objectKey.split(".").pop().toLowerCase() : "";
  const acceptedTypes = MIME_BY_EXTENSION.get(extension);
  if (!acceptedTypes || !acceptedTypes.has(contentType)) {
    errors.push("invalid:contentType");
  }

  const sizeBytes = input.sizeBytes;
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 ||
      sizeBytes > MAX_EVIDENCE_BYTES) {
    errors.push("invalid:sizeBytes");
  }

  const sha256 = typeof input.sha256 === "string" ? input.sha256.trim() : "";
  if (!SHA256_PATTERN.test(sha256)) errors.push("invalid:sha256");

  const uniqueErrors = [...new Set(errors)];
  return {
    valid: uniqueErrors.length === 0,
    errors: uniqueErrors,
    normalized: uniqueErrors.length === 0
      ? { evidenceType, objectKey, contentType, sizeBytes, sha256: sha256.toLowerCase() }
      : null
  };
}
