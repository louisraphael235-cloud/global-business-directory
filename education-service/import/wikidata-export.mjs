#!/usr/bin/env node
/**
 * Resumable Wikidata university export.
 * Fetches paginated Q3918 instances from WDQS and appends raw JSONL.
 * This script does not classify records, generate SQL, or write to D1.
 *
 * Usage:
 *   node education-service/import/wikidata-export.mjs [output.jsonl] [max-records]
 * Defaults: wikidata-universities-raw.jsonl, 50000 total records.
 * If the output file already exists, the exporter resumes from its last saved record.
 */
import { appendFile, readFile } from "node:fs/promises";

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

async function loadProgress() {
  const seen = new Set();
  let lastIri = "";
  let content;
  try {
    content = await readFile(OUTPUT, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return { seen, lastIri };
    throw error;
  }

  for (const [index, line] of content.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      throw new Error("Output file has invalid JSON on line " + (index + 1) +
        ". Keep a backup and repair the file before resuming.");
    }
    if (!/^Q[1-9]\d*$/.test(record.qid || "") ||
        typeof record.sourceUrl !== "string" ||
        !record.sourceUrl.endsWith("/entity/" + record.qid)) {
      throw new Error("Output file has an invalid record on line " + (index + 1) +
        ". Keep a backup and repair the file before resuming.");
    }
    seen.add(record.qid);
    lastIri = record.sourceUrl;
  }
  return { seen, lastIri };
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

  const progress = await loadProgress();
  const seen = progress.seen;
  let lastIri = progress.lastIri;
  let total = seen.size;
  let pageNumber = 0;

  process.stdout.write("Resuming with " + total + " saved records.\n");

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

      const record = {
        qid: match[1],
        name: label,
        source: "wikidata",
        sourceUrl: iri,
        license: "CC0-1.0",
        reviewStatus: "unreviewed",
      };
      lines.push(JSON.stringify(record));
      seen.add(match[1]);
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
