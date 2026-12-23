#!/usr/bin/env node
/**
 * Deterministic, review-only triage of discovered Wikidata education classes.
 * Signal bands are not approvals, institution records, or education levels.
 * No network access and no database writes.
 *
 * Usage: node wikidata-class-triage.mjs input.json [output-prefix]
 */
import { readFile, writeFile } from "node:fs/promises";

const input = process.argv[2] || "wikidata-education-class-candidates.json";
const prefix = process.argv[3] || "wikidata-education-class-triage";
const report = JSON.parse(await readFile(input, "utf8"));
if (!Array.isArray(report.candidates)) throw new Error("Candidate list is missing");

const directDescription = [
  /educational institution/, /educational establishment/, /school(?: for| of| in| that|,|$)/,
  /university/, /college/, /polytechnic/, /academy/, /kindergarten/,
  /vocational (?:school|college|institution|education)/, /technical (?:school|college|institute)/,
  /seminary/, /primary education/, /secondary education/, /higher education/,
  /training institution/
];
const directLabel = [
  /school/, /university/, /college/, /polytechnic/, /academy/, /kindergarten/,
  /seminary/, /vocational/, /technical institute/, /training institute/
];
const scopeWarnings = [
  ["governance_or_network", /school district|education ministry|education department|university system|school system|academy trust|education network|awarding body|priority enrolment area|school catchment|school attendance zone|public network of .* education|cooperative .* system|regional .* education organization/],
  ["subunit_or_facility", /\bfaculty\b|\bdepartment\b|\bcampus\b|school building|university building|dormitory|residence hall|component of .* university|college of .* university|university institute within/],
  ["historic_or_former", /former |historic |historical |defunct |disused |closed |in the empire of japan|historic form of/],
  ["research_or_non_teaching", /research institute|research organization|research centre|research center|research laboratory/]
];
const norm = value => String(value || "").normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/g, " ").trim();
const matchesAny = (value, patterns) => patterns.some(pattern => pattern.test(value));
const rows = report.candidates.map(item => {
  const label = norm(item.label);
  const description = norm(item.description);
  const combined = label + " " + description;
  const warnings = scopeWarnings.filter(([, pattern]) => pattern.test(combined)).map(([name]) => name);
  // A school-type class may mention its wider school system as context.
  // Do not mistake that contextual phrase for a governance/network entity.
  if (/^type of (?:school|educational institution)\\b/.test(description) && /\\bschool system\\b/.test(description)) {
    const governanceIndex = warnings.indexOf("governance_or_network");
    if (governanceIndex >= 0) warnings.splice(governanceIndex, 1);
  }
  const instanceOfQids = Array.isArray(item.instanceOfQids) ? item.instanceOfQids : [];
  const directSubclassQids = Array.isArray(item.directSubclassQids) ? item.directSubclassQids : [];
  const candidateStructure = directSubclassQids.length > 0
    ? "has_direct_subclass_claim"
    : instanceOfQids.length > 0
      ? "possible_instance_or_nonclass"
      : "no_direct_structure_claims_found";
  const descriptionEvidence = matchesAny(description, directDescription);
  const labelEvidence = matchesAny(label, directLabel);
  let reviewBand = "unclear";
  if (descriptionEvidence && warnings.length === 0) reviewBand = "strong_education_signal";
  else if ((descriptionEvidence || labelEvidence) && warnings.length === 0) reviewBand = "possible_education_signal";
  else if (warnings.length) reviewBand = "scope_warning";
  // A second, conservative classification dimension separates likely reusable
  // institution classes from networks, facilities and historical categories.
  // It is a review hint only; no category is an approval.
  let candidateKind = "unclear";
  let candidateKindReason = "insufficient_scope_or_structure_evidence";
  if (warnings.includes("governance_or_network")) {
    candidateKind = "institution_network_or_authority";
    candidateKindReason = "governance_or_network_scope_warning";
  } else if (warnings.includes("subunit_or_facility")) {
    candidateKind = "subunit_or_facility";
    candidateKindReason = "subunit_or_facility_scope_warning";
  } else if (warnings.includes("historic_or_former")) {
    candidateKind = "historic_or_closed_class";
    candidateKindReason = "historic_or_former_scope_warning";
  } else if (warnings.includes("research_or_non_teaching")) {
    candidateKind = "unclear";
    candidateKindReason = "research_or_non_teaching_requires_scope_review";
  } else if (directSubclassQids.length > 0 && descriptionEvidence) {
    const genericType = /^(school|university|college|polytechnic|academy|kindergarten|seminary|vocational school|technical school)$/i.test(String(item.label || "").trim());
    candidateKind = genericType ? "institution_class" : "institution_type";
    candidateKindReason = genericType ? "direct_subclass_and_generic_institution_label" : "direct_subclass_and_education_description";
  } else if (instanceOfQids.length > 0 && directSubclassQids.length === 0) {
    candidateKind = "unclear";
    candidateKindReason = "instance_claim_without_direct_subclass_claim";
  }

  const reasons = [];
  if (descriptionEvidence) reasons.push("description_contains_education_entity_term");
  if (labelEvidence) reasons.push("label_contains_education_entity_term");
  if (!label) reasons.push("missing_english_label");
  if (!description) reasons.push("missing_english_description");
  for (const warning of warnings) reasons.push("scope_warning:" + warning);
  if (!reasons.length) reasons.push("no_clear_education_entity_evidence");
  return {
    qid: item.qid, label: item.label, description: item.description,
    parentQids: item.parentQids, sourceUrl: item.sourceUrl,
    instanceOfQids, directSubclassQids, candidateStructure,
    candidateKind, candidateKindReason,
    reviewBand, evidence: { descriptionEvidence, labelEvidence },
    scopeWarnings: warnings, reasons,
    reviewStatus: "unreviewed_class_candidate"
  };
});
const counts = Object.fromEntries(["strong_education_signal","possible_education_signal","scope_warning","unclear"].map(key => [key, rows.filter(row => row.reviewBand === key).length]));
const kindCounts = Object.fromEntries(["institution_class","institution_type","institution_network_or_authority","subunit_or_facility","historic_or_closed_class","unclear"].map(key => [key, rows.filter(row => row.candidateKind === key).length]));
const output = {
  generatedAt: new Date().toISOString(),
  inputCandidateCount: report.candidates.length,
  reviewBandCounts: counts,
  candidateKindCounts: kindCounts,
  rulesAreScreeningOnly: true,
  educationLevelsAssigned: false,
  recordsApproved: false,
  institutionsExported: false,
  databaseWritten: false,
  note: "Automated keyword evidence only. Review bands do not establish that a class is a real institution, do not assign education levels, and do not approve records.",
  candidates: rows
};
await writeFile(prefix + ".json", JSON.stringify(output, null, 2) + "\n", "utf8");
const cell = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
const columns = ["qid","label","description","candidateStructure","candidateKind","candidateKindReason","instanceOfQids","directSubclassQids","reviewBand","descriptionEvidence","labelEvidence","scopeWarnings","reasons","sourceUrl","reviewStatus"];
const csv = [columns.join(","), ...rows.map(row => columns.map(key => {
  const value = key === "descriptionEvidence" || key === "labelEvidence" ? row.evidence[key] :
    key === "scopeWarnings" || key === "reasons" || key === "instanceOfQids" || key === "directSubclassQids" ? row[key].join("; ") : row[key];
  return cell(value);
}).join(","))].join("\n") + "\n";
await writeFile(prefix + ".csv", csv, "utf8");
console.log(JSON.stringify({inputCandidateCount: rows.length, reviewBandCounts: counts, candidateKindCounts: kindCounts, recordsApproved: 0, databaseWritten: false}, null, 2));
