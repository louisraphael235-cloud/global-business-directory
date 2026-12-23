#!/usr/bin/env node
/**
 * Discover candidate Wikidata education-institution classes for human review.
 * Research-only: no institution export, level assignment, approval, SQL, or DB writes.
 */
import { writeFile } from "node:fs/promises";

const ENDPOINT = "https://query-next.wikidata.org/sparql";
const API = "https://www.wikidata.org/w/api.php";
const OUTPUT = process.argv[2] || "wikidata-education-class-candidates.json";
const CSV_OUTPUT = process.argv[3] || OUTPUT.replace(/\.json$/i, ".csv");
const USER_AGENT = "GBD-Education-Directory-Research/1.4 (open data class discovery)";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const QUERY = `
SELECT DISTINCT ?class ?parent WHERE {
  VALUES ?parent { wd:Q2385804 wd:Q5341295 }
  ?class wdt:P279 ?parent.
}
LIMIT 500
`;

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

async function main() {
  const sparqlUrl = new URL(ENDPOINT);
  sparqlUrl.searchParams.set("query", QUERY);
  sparqlUrl.searchParams.set("format", "json");
  const result = await getJson(sparqlUrl, "application/sparql-results+json");
  const rows = (result?.results?.bindings || []).map(row => ({
    qid: (row.class?.value || "").split("/").pop(),
    parentQid: (row.parent?.value || "").split("/").pop(),
  })).filter(row => /^Q[1-9][0-9]*$/.test(row.qid) && /^Q[1-9][0-9]*$/.test(row.parentQid));

  const unique = new Map();
  for (const row of rows) unique.set(row.qid + "|" + row.parentQid, row);
  const relationships = [...unique.values()].slice(0, 500);
  const ids = [...new Set(relationships.flatMap(row => [row.qid, row.parentQid]))];

  const entities = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const apiUrl = new URL(API);
    apiUrl.searchParams.set("action", "wbgetentities");
    apiUrl.searchParams.set("ids", ids.slice(i, i + 50).join("|"));
    apiUrl.searchParams.set("props", "labels|descriptions");
    apiUrl.searchParams.set("languages", "en");
    apiUrl.searchParams.set("format", "json");
    const data = await getJson(apiUrl, "application/json");
    for (const [qid, entity] of Object.entries(data.entities || {})) {
      entities.set(qid, {
        label: entity.labels?.en?.value || "",
        description: entity.descriptions?.en?.value || "",
      });
    }
    if (i + 50 < ids.length) await sleep(500);
  }

  const candidates = relationships.map(({ qid, parentQid }) => ({
    qid,
    label: entities.get(qid)?.label || "",
    description: entities.get(qid)?.description || "",
    parentQid,
    parentLabel: entities.get(parentQid)?.label || "",
    source: "wikidata",
    sourceUrl: "https://www.wikidata.org/entity/" + qid,
    reviewStatus: "class_candidate_unreviewed",
    note: "Direct subclass candidate. Labels and descriptions are source metadata, not verification. Confirm educational scope before use.",
  }));

  const report = {
    generatedAt: new Date().toISOString(),
    candidateCount: candidates.length,
    queryLimit: 500,
    discoveryScope: "direct subclasses of educational institution (Q2385804) or educational organization (Q5341295)",
    candidates,
    safety: {
      institutionsExported: false,
      educationLevelsAssigned: false,
      recordsApproved: false,
      databaseWritten: false,
    },
  };
  await writeFile(OUTPUT, JSON.stringify(report, null, 2) + "\n", "utf8");

  const columns = ["qid", "label", "description", "parentQid", "parentLabel", "sourceUrl", "reviewStatus"];
  const csv = [columns.join(","), ...candidates.map(item =>
    columns.map(key => csvCell(item[key])).join(",")
  )].join("\n") + "\n";
  await writeFile(CSV_OUTPUT, csv, "utf8");

  process.stdout.write("Saved " + candidates.length +
    " unreviewed class relationships to " + OUTPUT + " and " + CSV_OUTPUT +
    ". No institutions were exported and no database was changed.\n");
}

main().catch(error => {
  console.error("Class discovery stopped:", error.message);
  process.exitCode = 1;
});
