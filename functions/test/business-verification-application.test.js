import test from "node:test";
import assert from "node:assert/strict";
import { validateVerificationApplicationDraft } from "../src/business-verification-application.js";

const validDraft = () => ({
  legalName: "Example Global Services Ltd.",
  tradingName: "Example Global",
  registrationCountry: "Canada",
  registrationNumber: "REG-12345",
  businessType: "Registered company",
  website: "https://example.com",
  representativeName: "Alex Example",
  representativeRole: "Director",
  representativeEmail: "alex@example.com",
  representativePhone: "+1 416 555 0100",
  operatingCountry: "Canada",
  city: "Toronto",
  businessAddress: "100 Example Street, Toronto",
  additionalNotes: "",
  evidenceTypes: ["business_registration", "representative_authorization"]
});

test("accepts a complete metadata-only application draft", () => {
  const result = validateVerificationApplicationDraft(validDraft());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.normalized.legalName, "Example Global Services Ltd.");
  assert.deepEqual(result.normalized.evidenceTypes, ["business_registration", "representative_authorization"]);
});

test("trims text and normalizes optional empty values", () => {
  const draft = validDraft();
  draft.legalName = "  Example Ltd.  ";
  draft.tradingName = "   ";
  draft.website = " ";
  const result = validateVerificationApplicationDraft(draft);
  assert.equal(result.valid, true);
  assert.equal(result.normalized.legalName, "Example Ltd.");
  assert.equal(result.normalized.tradingName, "");
  assert.equal(result.normalized.website, "");
});

test("requires core business, representative and location details", () => {
  const draft = validDraft();
  for (const key of [
    "legalName", "registrationCountry", "registrationNumber", "businessType",
    "representativeName", "representativeRole", "representativeEmail",
    "representativePhone", "operatingCountry", "city", "businessAddress"
  ]) draft[key] = "";
  const result = validateVerificationApplicationDraft(draft);
  assert.equal(result.valid, false);
  for (const key of ["legalName", "registrationNumber", "representativeEmail", "businessAddress"]) {
    assert.ok(result.errors.includes("required:" + key));
  }
});

test("rejects invalid email, phone, business type and non-HTTPS website", () => {
  const draft = validDraft();
  draft.representativeEmail = "not-an-email";
  draft.representativePhone = "123";
  draft.businessType = "Unrecognized";
  draft.website = "http://example.com";
  const result = validateVerificationApplicationDraft(draft);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("invalid:representativeEmail"));
  assert.ok(result.errors.includes("invalid:representativePhone"));
  assert.ok(result.errors.includes("invalid:businessType"));
  assert.ok(result.errors.includes("invalid:website"));
});

test("rejects unexpected fields including client payment, decision and badge claims", () => {
  const draft = validDraft();
  draft.paymentConfirmed = true;
  draft.verificationStatus = "approved";
  draft.badge = true;
  const result = validateVerificationApplicationDraft(draft);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("unexpected_field:paymentConfirmed"));
  assert.ok(result.errors.includes("unexpected_field:verificationStatus"));
  assert.ok(result.errors.includes("unexpected_field:badge"));
  assert.equal(result.normalized, null);
});

test("accepts only known, unique evidence category identifiers", () => {
  const duplicate = validDraft();
  duplicate.evidenceTypes = ["business_registration", "business_registration"];
  assert.ok(validateVerificationApplicationDraft(duplicate).errors.includes("invalid:evidenceTypes"));

  const unknown = validDraft();
  unknown.evidenceTypes = ["passport_scan"];
  assert.ok(validateVerificationApplicationDraft(unknown).errors.includes("invalid:evidenceTypes"));
});

test("rejects malformed payloads and overlong fields", () => {
  assert.equal(validateVerificationApplicationDraft(null).valid, false);
  assert.equal(validateVerificationApplicationDraft([]).valid, false);
  const draft = validDraft();
  draft.legalName = "x".repeat(161);
  assert.ok(validateVerificationApplicationDraft(draft).errors.includes("too_long:legalName"));
});

test("does not accept document bytes or arbitrary file metadata", () => {
  const draft = validDraft();
  draft.fileBytes = "base64-secret";
  draft.documentUrl = "https://public.example.com/id.png";
  const result = validateVerificationApplicationDraft(draft);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("unexpected_field:fileBytes"));
  assert.ok(result.errors.includes("unexpected_field:documentUrl"));
});

test("correctly handles whitespace in email addresses and counts phone digits only", () => {
  const valid = validDraft();
  valid.representativeEmail = "susan.smith@business.com";
  valid.representativePhone = "+1 (416) 555-0100";
  assert.equal(validateVerificationApplicationDraft(valid).valid, true);

  const tooShort = validDraft();
  tooShort.representativePhone = "1-2-3-4-5-6";
  const result = validateVerificationApplicationDraft(tooShort);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes("invalid:representativePhone"));
});
