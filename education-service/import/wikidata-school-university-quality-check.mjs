#!/usr/bin/env node
/**
 * Category-aware, review-only QC for primary schools, secondary schools and universities.
 * Preserves every row. Flags only specific structural clues; never approves/imports.
 * Usage: node wikidata-school-university-quality-check.mjs input.jsonl [output-prefix]
 */
import { readFile, writeFile } from "node:fs/promises";

const input = process.argv[2] || "wikidata-school-university-raw.jsonl";
const prefix = process.argv[3] || "wikidata-school-university";
const raw = await readFile(input, "utf8");
const rows = raw.split(/\r?\n/).filter(Boolean).map((line, i) => {
  try { return JSON.parse(line); }
  catch { throw new Error(`Invalid JSON on line ${i + 1}`); }
});
const norm = value => String(value || "").trim().normalize("NFKC").toLocaleLowerCase("en");
const counts = new Map();
for (const row of rows) {
  const key = String(row.category || "unknown") + ":" + norm(row.name);
  if (norm(row.name)) counts.set(key, (counts.get(key) || 0) + 1);
}
const structuralPatterns = [
  ["faculty_or_department", /\b(faculty|department|school of [\w -]+ at)\b/i],
  ["campus_or_branch", /\b(branch campus|campus of|satellite campus|branch of)\b/i],
  ["research_or_medical_facility", /\b(research (institute|centre|center|laboratory)|hospital|medical centre|medical center)\b/i],
  ["administrative_or_network", /\b(school district|education authority|education ministry|university system|school system|academy trust)\b/i]
];
const reviewed = rows.map(row => {
  const reasons = [];
  const qid = /^Q[1-9][0-9]*$/.test(String(row.qid || ""));
  const name = String(row.name || "").trim();
  if (!qid) reasons.push("invalid_or_missing_qid");
  if (!name) reasons.push("missing_name");
  if (name && norm(name) === norm(row.qid)) reasons.push("qid_used_as_name");
  const key = String(row.category || "unknown") + ":" + norm(name);
  if (name && counts.get(key) > 1) reasons.push("duplicate_name_within_category_needs_entity_check");
  const matched = structuralPatterns.filter(([, pattern]) => pattern.test(name)).map(([hint]) => hint);
  if (matched.length) reasons.push("possible_subunit_or_non_school_institution_type");
  if (!["primary_school", "secondary_school", "university"].includes(row.category)) reasons.push("unexpected_category");
  if (row.source !== "wikidata") reasons.push("unexpected_source");
  if (!String(row.sourceUrl || "").endsWith("/" + String(row.qid || ""))) reasons.push("source_url_qid_mismatch");
  if (row.license !== "CC0-1.0") reasons.push("unexpected_or_missing_license");
  return { ...row, qualityControl: { status: reasons.length ? "needs_review" : "unreviewed_candidate", reasons, possibleTypeHints: matched } };
});
const flagged = reviewed.filter(row => row.qualityControl.status === "needs_review");
const candidate = reviewed.filter(row => row.qualityControl.status === "unreviewed_candidate");
const jsonl = list => list.map(row => JSON.stringify(row)).join("\n") + (list.length ? "\n" : "");
const csvCell = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
const columns = ["qid","name","category","qc_status","reasons","type_hints","sourceUrl"];
const csv = [columns.map(csvCell).join(","), ...reviewed.map(row => [
  row.qid, row.name, row.category, row.qualityControl.status,
  row.qualityControl.reasons.join(";"), row.qualityControl.possibleTypeHints.join(";"), row.sourceUrl
].map(csvCell).join(","))].join("\n") + "\n";
await Promise.all([
  writeFile(`${prefix}-qc-all.jsonl`, jsonl(reviewed)),
  writeFile(`${prefix}-qc-flagged.jsonl`, jsonl(flagged)),
  writeFile(`${prefix}-qc-candidates-unreviewed.jsonl`, jsonl(candidate)),
  writeFile(`${prefix}-qc-report.csv`, csv)
]);
const categoryCounts = {};
for (const category of ["primary_school", "secondary_school", "university"]) {
  const group = reviewed.filter(row => row.category === category);
  categoryCounts[category] = {
    total: group.length,
    needsReview: group.filter(row => row.qualityControl.status === "needs_review").length,
    unreviewedCandidates: group.filter(row => row.qualityControl.status === "unreviewed_candidate").length
  };
}
const summary = {
  inputRecords: rows.length,
  uniqueQids: new Set(rows.map(row => row.qid)).size,
  flaggedForReview: flagged.length,
  unreviewedCandidates: candidate.length,
  categoryCounts,
  duplicateNameRecords: flagged.filter(row => row.qualityControl.reasons.includes("duplicate_name_within_category_needs_entity_check")).length,
  structuralHintRecords: flagged.filter(row => row.qualityControl.reasons.includes("possible_subunit_or_non_school_institution_type")).length,
  invalidOrMissingQid: reviewed.filter(row => row.qualityControl.reasons.includes("invalid_or_missing_qid")).length,
  importApproved: 0,
  databaseWritten: false,
  note: "Category-aware name screening only. Flags are review hints, not proof of invalidity. No records are verified or approved."
};
await writeFile(`${prefix}-qc-summary.json`, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
