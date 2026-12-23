#!/usr/bin/env node
/**
 * Discover candidate Wikidata education-institution classes for human review.
 * Research-only: no institution export, level assignment, approval, SQL, or DB writes.
 * Keep the WDQS query minimal; retrieve labels separately through the Wikidata API.
 */
import { writeFile } from "node:fs/promises";

const ENDPOINT = "https://query-next.wikidata.org/sparql";
const API = "https://www.wikidata.org/w/api.php";
const OUTPUT = process.argv[2] || "wikidata-education-class-candidates.json";
const USER_AGENT = "GBD-Education-Directory-Research/1.2 (open data class discovery)";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const QUERY = `
SELECT DISTINCT ?class WHERE {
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
        throw new Error("Wikidata returned HTTP " + response.status);
      }
      lastError = new Error("Wikidata returned HTTP " + response.status);
      const retryAfter = Number(response.headers.get("retry-after") || 0);
      await sleep(Math.max(retryAfter * 1000, attempt * 5000));
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(attempt * 5000);
    }
  }
  throw lastError || new Error("Wikidata request failed");
}

async function main() {
  const sparqlUrl = new URL(ENDPOINT);
  sparqlUrl.searchParams.set("query", QUERY);
  sparqlUrl.searchParams.set("format", "json");
  const result = await getJson(sparqlUrl, "application/sparql-results+json");
  const qids = [...new Set((result?.results?.bindings || [])
    .map(row => (row.class?.value || "").split("/").pop()).filter(qid => /^Q[1-9][0-9]*$/.test(qid))
    .filter(Boolean))].slice(0, 500);

  const labels = new Map();
  for (let i = 0; i < qids.length; i += 50) {
    const batch = qids.slice(i, i + 50);
    const apiUrl = new URL(API);
    apiUrl.searchParams.set("action", "wbgetentities");
    apiUrl.searchParams.set("ids", batch.join("|"));
    apiUrl.searchParams.set("props", "labels");
    apiUrl.searchParams.set("languages", "en");
    apiUrl.searchParams.set("format", "json");
    const data = await getJson(apiUrl, "application/json");
    for (const [qid, entity] of Object.entries(data.entities || {})) {
      labels.set(qid, entity.labels?.en?.value || "");
    }
    if (i + 50 < qids.length) await sleep(500);
  }

  const candidates = qids.map(qid => ({
    qid,
    label: labels.get(qid) || "",
    source: "wikidata",
    sourceUrl: "https://www.wikidata.org/entity/" + qid,
    reviewStatus: "class_candidate_unreviewed",
    note: "Direct subclass candidate of educational institution (Q2385804) or educational organization (Q5341295); this bounded discovery is not a complete global education-class inventory. Verify meaning and scope before use.",
  }));

  await writeFile(OUTPUT, JSON.stringify({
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
  }, null, 2) + "\n", "utf8");

  process.stdout.write("Saved " + candidates.length +
    " unreviewed direct-subclass candidates to " + OUTPUT +
    ". This is a bounded discovery list, not a complete inventory; no institutions were exported and no database was changed.\n");
}

main().catch(error => {
  console.error("Class discovery stopped:", error.message);
  process.exitCode = 1;
});
