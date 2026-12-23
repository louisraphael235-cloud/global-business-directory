#!/usr/bin/env node
/**
 * Automated, resumable-friendly Wikidata university export.
 * Fetches paginated Q3918 instances from WDQS and writes raw JSONL.
 * This script does not classify records, generate SQL, or write to D1.
 *
 * Usage:
 *   node education-service/import/wikidata-export.mjs [output.jsonl] [max-records]
 * Defaults: wikidata-universities-raw.jsonl, 50000 records.
 */
import { appendFile, writeFile } from "node:fs/promises";

const ENDPOINT = "https://query-next.wikidata.org/sparql";
const PAGE_SIZE = 500;
const MAX_RECORDS = Number(process.argv[3] || 50000);
const OUTPUT = process.argv[2] || "wikidata-universities-raw.jsonl";
const USER_AGENT = "GBD-Education-Directory-Research/1.0 (open data export; contact: repository maintainer)";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function escapeSparqlString(value) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildQuery(lastIri) {
  const cursorFilter = lastIri
    ? 'FILTER(STR(?institution) > "' + escapeSparqlString(lastIri) + '")'
    : "";
  return [
    "SELECT ?institution ?institutionLabel WHERE {",
    "  ?institution wdt:P31 wd:Q3918.",
    "  " + cursorFilter,
    '  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }',
    "}",
    "ORDER BY ?institution",
    "LIMIT " + PAGE_SIZE,
  ].join("\n");
}

async function fetchPage(query, pageNumber) {
  const url = new URL(ENDPOINT);
  url.searchParams.set("query", query);
  url.searchParams.set("format", "json");

  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/sparql-results+json",
          "User-Agent": USER_AGENT,
        },
        signal: AbortSignal.timeout(90000),
      });
      if (response.ok) return await response.json();

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 6) {
        throw new Error("HTTP " + response.status + " on page " + pageNumber);
      }
      const retryAfter = Number(response.headers.get("retry-after") || 0);
      await sleep(Math.max(retryAfter * 1000, attempt * 5000));
    } catch (error) {
      if (attempt === 6) throw error;
      await sleep(attempt * 5000);
    }
  }
  throw new Error("Unable to fetch page " + pageNumber);
}

async function main() {
  if (!Number.isSafeInteger(MAX_RECORDS) || MAX_RECORDS < 1) {
    throw new Error("max-records must be a positive whole number");
  }

  await writeFile(OUTPUT, "", "utf8");
  let lastIri = "";
  let total = 0;
  let pageNumber = 0;
  const seen = new Set();

  while (total < MAX_RECORDS) {
    pageNumber++;
    const result = await fetchPage(buildQuery(lastIri), pageNumber);
    const bindings = result?.results?.bindings || [];
    if (bindings.length === 0) break;

    const lines = [];
    for (const item of bindings) {
      const iri = item.institution?.value || "";
      const label = item.institutionLabel?.value || "";
      const match = iri.match(/\/entity\/(Q[1-9]\d*)$/);
      if (!match || seen.has(match[1])) continue;
      seen.add(match[1]);
      lines.push(JSON.stringify({
        qid: match[1],
        name: label,
        source: "wikidata",
        sourceUrl: iri,
        license: "CC0-1.0",
        reviewStatus: "unreviewed",
      }));
      lastIri = iri;
      total++;
      if (total >= MAX_RECORDS) break;
    }

    if (lines.length) await appendFile(OUTPUT, lines.join("\n") + "\n", "utf8");
    process.stdout.write("Page " + pageNumber + ": received " + bindings.length +
      ", saved " + lines.length + ", total " + total + "\n");

    if (bindings.length < PAGE_SIZE || total >= MAX_RECORDS) break;
    await sleep(1500);
  }

  process.stdout.write("Finished. Saved " + total + " raw records to " + OUTPUT +
    ". Records remain unreviewed; no database was changed.\n");
}

main().catch((error) => {
  console.error("Wikidata export stopped:", error.message);
  process.exitCode = 1;
});
