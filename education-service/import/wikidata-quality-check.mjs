#!/usr/bin/env node
/**
 * Deterministic quality-control pass for raw Wikidata university exports.
 * This does NOT decide whether an institution is legitimate and never approves
 * records for import. It flags records for review and preserves every input row.
 *
 * Usage: node wikidata-quality-check.mjs input.jsonl [output-prefix]
 */
import { readFile, writeFile } from "node:fs/promises";

const input = process.argv[2] || "wikidata-universities-raw.jsonl";
const prefix = process.argv[3] || "wikidata-universities";
const raw = await readFile(input, "utf8");
const rows = raw.split(/\r?\n/).filter(Boolean).map((line, i) => {
  try { return JSON.parse(line); }
  catch { throw new Error(`Invalid JSON on line ${i + 1}`); }
});

const nameKey = (s) => String(s || "").trim().normalize("NFKC").toLocaleLowerCase("en");
const counts = new Map();
for (const row of rows) {
  const key = nameKey(row.name);
  if (key) counts.set(key, (counts.get(key) || 0) + 1);
}
const suspiciousTerms = [
  "faculty", "department", "campus", "branch", "school", "college",
  "institute", "research", "hospital", "center", "centre", "academy",
  "seminary", "training center", "training centre"
];
const reviewed = rows.map((row) => {
  const reasons = [];
  const qid = /^Q[1-9][0-9]*$/.test(String(row.qid || ""));
  const name = String(row.name || "").trim();
  if (!qid) reasons.push("invalid_or_missing_qid");
  if (!name) reasons.push("missing_name");
  if (name && nameKey(name) === nameKey(row.qid)) reasons.push("qid_used_as_name");
  if (name && counts.get(nameKey(name)) > 1) reasons.push("duplicate_name_needs_entity_check");
  const lower = name.toLocaleLowerCase("en");
  const terms = suspiciousTerms.filter(term => lower.includes(term));
  if (terms.length) reasons.push("possible_subunit_or_non_university_type");
  if (row.source !== "wikidata") reasons.push("unexpected_source");
  if (!String(row.sourceUrl || "").includes(String(row.qid || ""))) reasons.push("source_url_qid_mismatch");
  return {
    ...row,
    qualityControl: {
      status: reasons.length ? "needs_review" : "unreviewed_candidate",
      reasons,
      possibleTypeHints: terms
    }
  };
});

const flagged = reviewed.filter(r => r.qualityControl.status === "needs_review");
const candidate = reviewed.filter(r => r.qualityControl.status === "unreviewed_candidate");
const jsonl = a => a.map(x => JSON.stringify(x)).join("\n") + (a.length ? "\n" : "");
const csvCell = v => '"' + String(v ?? "").replaceAll('"', '""') + '"';
const csv = [
  ["qid","name","qc_status","reasons","type_hints","sourceUrl"].map(csvCell).join(","),
  ...reviewed.map(r => [
    r.qid, r.name, r.qualityControl.status,
    r.qualityControl.reasons.join(";"),
    r.qualityControl.possibleTypeHints.join(";"),
    r.sourceUrl
  ].map(csvCell).join(","))
].join("\n") + "\n";

await Promise.all([
  writeFile(`${prefix}-qc-all.jsonl`, jsonl(reviewed)),
  writeFile(`${prefix}-qc-flagged.jsonl`, jsonl(flagged)),
  writeFile(`${prefix}-qc-candidates-unreviewed.jsonl`, jsonl(candidate)),
  writeFile(`${prefix}-qc-report.csv`, csv)
]);

const summary = {
  inputRecords: rows.length,
  uniqueQids: new Set(rows.map(r => r.qid)).size,
  flaggedForReview: flagged.length,
  unreviewedCandidates: candidate.length,
  qidUsedAsName: flagged.filter(r => r.qualityControl.reasons.includes("qid_used_as_name")).length,
  duplicateNameRecords: flagged.filter(r => r.qualityControl.reasons.includes("duplicate_name_needs_entity_check")).length,
  possibleSubunitOrNonUniversityHints: flagged.filter(r => r.qualityControl.reasons.includes("possible_subunit_or_non_university_type")).length,
  importApproved: 0,
  note: "Name-based flags are screening hints only. No record is verified or approved for import."
};
await writeFile(`${prefix}-qc-summary.json`, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
