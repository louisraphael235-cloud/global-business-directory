import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_EVIDENCE_BYTES,
  validatePrivateEvidenceMetadata
} from "../src/business-verification-evidence.js";

const validEvidence = () => ({
  evidenceType: "business_registration",
  objectKey: "verification-evidence/business_123/abcdefghijklmnop.pdf",
  contentType: "application/pdf",
  sizeBytes: 1024,
  sha256: "a".repeat(64)
});

test("accepts private evidence metadata with matching file type and checksum", () => {
  const result = validatePrivateEvidenceMetadata(validEvidence());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.normalized.sha256, "a".repeat(64));
});

test("rejects public URLs and object keys outside the private evidence prefix", () => {
  const input = validEvidence();
  input.objectKey = "https://public.example.com/identity.pdf";
  const result = validatePrivateEvidenceMetadata(input);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("invalid:objectKey"));
});

test("rejects MIME type and extension mismatches", () => {
  const input = validEvidence();
  input.contentType = "image/png";
  const result = validatePrivateEvidenceMetadata(input);
  assert.ok(result.errors.includes("invalid:contentType"));
});

test("rejects unknown evidence categories and malformed checksums", () => {
  const input = validEvidence();
  input.evidenceType = "passport_scan";
  input.sha256 = "not-a-checksum";
  const result = validatePrivateEvidenceMetadata(input);
  assert.ok(result.errors.includes("invalid:evidenceType"));
  assert.ok(result.errors.includes("invalid:sha256"));
});

test("enforces a positive size and a 10 MiB metadata limit", () => {
  const tooLarge = validEvidence();
  tooLarge.sizeBytes = MAX_EVIDENCE_BYTES + 1;
  assert.ok(validatePrivateEvidenceMetadata(tooLarge).errors.includes("invalid:sizeBytes"));

  const empty = validEvidence();
  empty.sizeBytes = 0;
  assert.ok(validatePrivateEvidenceMetadata(empty).errors.includes("invalid:sizeBytes"));
});

test("rejects client-controlled URLs, approval flags and arbitrary metadata", () => {
  const input = validEvidence();
  input.downloadUrl = "https://public.example.com/file.pdf";
  input.approved = true;
  const result = validatePrivateEvidenceMetadata(input);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("unexpected_field:downloadUrl"));
  assert.ok(result.errors.includes("unexpected_field:approved"));
});
