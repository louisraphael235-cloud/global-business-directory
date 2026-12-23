#!/usr/bin/env node
/**
 * Discover candidate Wikidata education-institution classes for human review.
 * Research-only: hints are screening aids, never approved institution types or levels.
 * No institution export, level assignment, approval, SQL, or DB writes.
 */
import { writeFile } from "node:fs/promises";

const ENDPOINT = "https://query-next.wikidata.org/sparql";
const API = "https://www.wikidata.org/w/api.php";
const OUTPUT = process.argv[2] || "wikidata-education-class-candidates.json";
const CSV_OUTPUT = process.argv[3] || OUTPUT.replace(/\.json$/i, ".csv");
const USER_AGENT = "GBD-Education-Directory-Research/1.7 (open data class discovery)";
const PAGE_SIZE = 1000;
const MAX_PAGES = 8;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildQuery(offset) {
  return `
SELECT DISTINCT ?class ?parent WHERE {
  VALUES ?parent { wd:Q2385804 wd:Q5341295 }
  ?class wdt:P279+ ?parent.
  FILTER(?class != ?parent)
}
ORDER BY ?class ?parent
LIMIT ${PAGE_SIZE}
OFFSET ${offset}
`;
}

async function getJson(url, accept, attempts = 6) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: accept, "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(60000),
      });
      if (response.ok) return await response.json();
      if (response.status !== 429 && response.status < 500) {
        throw new Error("Wikidata returned non-retryable HTTP " + response.status);
      }
      lastError = new Error("Wikidata returned HTTP " + response.status);
      const retryAfter = Number(response.headers.get("retry-after") || 0);
      if (attempt < attempts) await sleep(Math.max(retryAfter * 1000, attempt * 5000));
    } catch (error) {
      lastError = error;
      if (attempt < attempts && !String(error.message).includes("non-retryable")) {
        await sleep(attempt * 5000);
      } else {
        throw error;
      }
    }
  }
  throw lastError || new Error("Wikidata request failed");
}

const csvCell = (value) => '"' + String(value ?? "").replace(/"/g, '""') + '"';

function getReviewHints(label, description, parentLabel) {
  const text = (label + " " + description + " " + parentLabel).toLowerCase();
  const hints = [];
  if (/primary|elementary|kindergarten|nursery|infant|preschool/.test(text)) hints.push("school_early_or_primary_hint");
  if (/secondary|high school|middle school|junior high|lyceum|upper school/.test(text)) hints.push("school_secondary_hint");
  if (/university|higher education|college|tertiary|institute of technology|polytechnic/.test(text)) hints.push("higher_education_hint");
  if (/vocational|technical school|trade school|apprentice|industrial training/.test(text)) hints.push("vocational_technical_hint");
  if (/school district|education ministry|education department|academy trust|qualification awarding body|university system/.test(text)) hints.push("education_governance_or_network_hint");
  if (/faculty|department|campus|hall of|school building|former educational/.test(text)) hints.push("possible_subunit_or_historic_entity_hint");
  if (!hints.length) hints.push("needs_manual_scope_review");
  return hints;
}

async function main() {
  // Fetch bounded pages so the discovery does not silently stop at one result window.
  const rows = [];
  let queryPages = 0;
  let lastPageSize = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const sparqlUrl = new URL(ENDPOINT);
    sparqlUrl.searchParams.set("query", buildQuery(page * PAGE_SIZE));
    sparqlUrl.searchParams.set("format", "json");
    const result = await getJson(sparqlUrl, "application/sparql-results+json");
    const pageRows = (result?.results?.bindings || []).map(row => ({
      qid: (row.class?.value || "").split("/").pop(),
      parentQid: (row.parent?.value || "").split("/").pop(),
    })).filter(row => /^Q[1-9][0-9]*$/.test(row.qid) && /^Q[1-9][0-9]*$/.test(row.parentQid));
    rows.push(...pageRows);
    queryPages++;
    lastPageSize = pageRows.length;
    if (pageRows.length < PAGE_SIZE) break;
    if (page + 1 < MAX_PAGES) await sleep(2000);
  }
  const reachedPageCap = queryPages === MAX_PAGES && lastPageSize === PAGE_SIZE;

  // One candidate per class QID; retain every discovered parent relationship.
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.qid)) grouped.set(row.qid, { qid: row.qid, parentQids: new Set() });
    grouped.get(row.qid).parentQids.add(row.parentQid);
  }
  const relationships = [...grouped.values()].map(row => ({
    qid: row.qid,
    parentQids: [...row.parentQids].sort(),
  }));
  const ids = [...new Set(relationships.flatMap(row => [row.qid, ...row.parentQids]))];

  const entities = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const apiUrl = new URL(API);
    apiUrl.searchParams.set("action", "wbgetentities");
    apiUrl.searchParams.set("ids", ids.slice(i, i + 50).join("|"));
    apiUrl.searchParams.set("props", "labels|descriptions|claims");
    apiUrl.searchParams.set("languages", "en");
    apiUrl.searchParams.set("format", "json");
    const data = await getJson(apiUrl, "application/json");
    for (const [qid, entity] of Object.entries(data.entities || {})) {
      entities.set(qid, {
        label: entity.labels?.en?.value || "",
        description: entity.descriptions?.en?.value || "",
        instanceOfQids: (entity.claims?.P31 || []).map(claim => claim.mainsnak?.datavalue?.value?.id).filter(Boolean).sort(),
        directSubclassQids: (entity.claims?.P279 || []).map(claim => claim.mainsnak?.datavalue?.value?.id).filter(Boolean).sort(),
      });
    }
    if (i + 50 < ids.length) await sleep(500);
  }

  const candidates = relationships.map(({ qid, parentQids }) => {
    const label = entities.get(qid)?.label || "";
    const description = entities.get(qid)?.description || "";
    const parentLabels = parentQids.map(parentQid => entities.get(parentQid)?.label || "");
    const parentLabel = parentLabels.filter(Boolean).join("; ");
    const reviewHints = getReviewHints(label, description, parentLabel);
    return {
      qid, label, description,
      parentQid: parentQids[0] || "",
      parentLabel,
      parentQids,
      parentLabels,
      instanceOfQids: entities.get(qid)?.instanceOfQids || [],
      directSubclassQids: entities.get(qid)?.directSubclassQids || [],
      metadataStatus: !label ? "missing_english_label" : !description ? "missing_english_description" : "label_and_description_present",
      reviewHints,
      source: "wikidata",
      sourceUrl: "https://www.wikidata.org/entity/" + qid,
      reviewStatus: "class_candidate_unreviewed",
      note: "Keyword hints are screening aids only. They do not verify the class or assign an education level. Confirm educational scope before use.",
    };
  });

  const hintCounts = {};
  for (const candidate of candidates) {
    for (const hint of candidate.reviewHints) hintCounts[hint] = (hintCounts[hint] || 0) + 1;
  }
  const report = {
    generatedAt: new Date().toISOString(),
    candidateCount: candidates.length,
    metadataSummary: {
      missingEnglishLabel: candidates.filter(x => !x.label).length,
      missingEnglishDescription: candidates.filter(x => !x.description).length,
    },
    reviewHintCounts: hintCounts,
    queryLimit: PAGE_SIZE * MAX_PAGES,
    queryPages,
    reachedPageCap,
    uniqueClassCount: candidates.length,
    parentRelationshipCount: rows.length,
    discoveryScope: "transitive Wikidata subclass descendants of educational institution (Q2385804) or educational organization (Q5341295); up to 8000 class-parent relationships in eight paginated batches",
    candidates,
    safety: {
      hintsAreNotApprovals: true,
      educationLevelsAssigned: false,
      institutionsExported: false,
      recordsApproved: false,
      databaseWritten: false,
    },
  };
  await writeFile(OUTPUT, JSON.stringify(report, null, 2) + "\n", "utf8");

  const columns = ["qid", "label", "description", "parentQid", "parentLabel", "parentQids", "instanceOfQids", "directSubclassQids", "metadataStatus", "reviewHints", "sourceUrl", "reviewStatus"];
  const csv = [columns.join(","), ...candidates.map(item =>
    columns.map(key => csvCell(Array.isArray(item[key]) ? item[key].join("; ") : item[key])).join(",")
  )].join("\n") + "\n";
  await writeFile(CSV_OUTPUT, csv, "utf8");

  process.stdout.write("Saved " + candidates.length +
    " unique unreviewed class candidates from " + rows.length + " parent relationships across " + queryPages + " pages with metadata checks and non-approval review hints to " +
    OUTPUT + " and " + CSV_OUTPUT + ". No institutions were exported and no database was changed.\n");
}

main().catch(error => {
  console.error("Class discovery stopped:", error.message);
  process.exitCode = 1;
});
