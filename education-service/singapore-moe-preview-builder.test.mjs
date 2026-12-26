import test from "node:test";
import assert from "node:assert/strict";
import { buildSingaporeMoePreview } from "./singapore-moe-preview-builder.js";
const row = (school_name, mainlevel_code, extra = {}) => ({ school_name, mainlevel_code, address: "1 Example Road", postal_code: "123456", ...extra });
test("maps published primary and secondary level variants", () => {
  const result = buildSingaporeMoePreview([row("Example Primary","PRIMARY"),row("Example Secondary","SECONDARY (S1-S5)"),row("Example Secondary 2","SECONDARY (S1-S4)"),row("Example Junior College","JUNIOR COLLEGE"),row("Example Centralized Institute","CENTRALIZED INSTITUTE")]);
  assert.deepEqual(result.records.map((item) => item.institution.educationLevels[0]), ["primary","secondary","secondary","pre-university","pre-university"]);
  assert.equal(result.summary.rowsNeedingReview, 0);
});
test("maps mixed-level school variants and both centralized institute spellings", () => {
  const result = buildSingaporeMoePreview([row("Mixed Secondary JC","MIXED LEVEL (S1-JC2)"),row("Mixed Primary Secondary","MIXED LEVEL (P1-S4)"),row("Mixed Secondary JC Range","MIXED LEVEL (S1-S5, JC1-JC2)"),row("Centralised Institute","CENTRALISED INSTITUTE")]);
  assert.deepEqual(result.records.map((item) => item.institution.educationLevels[0]), ["mixed","mixed","mixed","pre-university"]);
  assert.equal(result.summary.rowsNeedingReview, 0);
});
test("maps mixed-level school variants", () => {
  const result = buildSingaporeMoePreview([row("Mixed A","MIXED LEVEL (S1-JC2)"),row("Mixed B","MIXED LEVEL (P1-S4)"),row("Mixed C","MIXED LEVEL (S1-S5, JC1-JC2)")]);
  assert.deepEqual(result.records.map((item) => item.institution.educationLevels[0]), ["mixed","mixed","mixed"]);
  assert.equal(result.summary.rowsNeedingReview, 0);
});
test("caps default preview at ten rows and never includes staff names", () => {
  const rows = Array.from({ length: 12 }, (_, i) => row(`Example School ${i+1}`,"PRIMARY",{principal_name:"PERSONAL NAME",first_vp_name:"PERSONAL NAME"}));
  const result = buildSingaporeMoePreview(rows,{sourceRowCount:337});
  assert.equal(result.records.length,10); assert.equal(result.datasetMetadata.returnedRowCount,12); assert.equal(result.datasetMetadata.previewRowCount,10);
  assert.ok(result.records.every((item) => !JSON.stringify(item).includes("PERSONAL NAME")));
  assert.ok(result.records.every((item) => item.validation.excludedColumns.includes("principal_name")));
  assert.equal(result.rules.noD1Writes,true);
});
test("supports a larger explicitly requested review batch without changing the safe default", () => {
  const rows = Array.from({length:337},(_,i)=>row(`School ${i+1}`,"PRIMARY"));
  const result = buildSingaporeMoePreview(rows,{maxPreviewRows:500});
  assert.equal(result.records.length,337); assert.equal(result.rules.maxPreviewRows,500);
  assert.equal(result.summary.validPreviewRows,337); assert.equal(result.summary.rowsNeedingReview,0);
});
test("restores omitted leading zeros in Singapore school postcodes and preserves source values", () => {
  const result = buildSingaporeMoePreview([
    row("Cantonment Primary School","PRIMARY",{postal_code:"88256"}),
    row("CHIJ (Kellock)","PRIMARY",{postal_code:"99757"}),
    row("CHIJ St. Theresa's Convent","SECONDARY",{postal_code:"99138"}),
    row("Radin Mas Primary School","PRIMARY",{postal_code:"99840"}),
  ]);
  assert.deepEqual(result.records.map((item) => item.institution.postalCode), ["088256","099757","099138","099840"]);
  assert.deepEqual(result.records.map((item) => item.institution.sourcePostalCode), ["88256","99757","99138","99840"]);
  assert.equal(result.summary.rowsNeedingReview, 0);
});
test("flags invalid postal codes and unknown education levels", () => {
  const result=buildSingaporeMoePreview([row("Needs Review School","UNKNOWN LEVEL",{postal_code:"123"})]);
  assert.equal(result.records[0].validation.status,"needs-review");
  assert.ok(result.records[0].validation.errors.includes("unmapped_mainlevel_code"));
  assert.ok(result.records[0].validation.errors.includes("invalid_singapore_postal_code"));
});
test("normalizes official bare school website hostnames", () => {
  const result=buildSingaporeMoePreview([row("Example Junior College","JUNIOR COLLEGE",{url_address:"www.example.moe.edu.sg"})]);
  assert.equal(result.records[0].institution.website,"https://www.example.moe.edu.sg");
  assert.equal(result.records[0].validation.status,"preview-only");
});
test("flags duplicate school names inside the preview", () => {
  const result=buildSingaporeMoePreview([row("Same School","PRIMARY"),row(" same   school ","PRIMARY")]);
  assert.ok(result.records.every((item)=>item.validation.errors.includes("duplicate_name_within_preview")));
  assert.deepEqual(result.summary.duplicateNames,["same school"]);
});
