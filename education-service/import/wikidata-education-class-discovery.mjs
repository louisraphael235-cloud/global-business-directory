#!/usr/bin/env node
/**
 * Discover candidate Wikidata education-institution classes for human review.
 * Research-only: no institution export, level assignment, approval, SQL, or DB writes.
 *
 * This intentionally uses a bounded direct-subclass query rather than a recursive
 * P279* scan or regex scan across all English labels, which can overload WDQS.
 */
import { writeFile } from "node:fs/promises";

const ENDPOINT = "https://query-next.wikidata.org/sparql";
const OUTPUT = process.argv[2] || "wikidata-education-class-candidates.json";
const USER_AGENT = "GBD-Education-Directory-Research/1.1 (open data class discovery)";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const QUERY = `
SELECT DISTINCT ?class ?classLabel WHERE {
  ?class wdt:P279 wd:Q3914.
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
ORDER BY LCASE(STR(?classLabel))
LIMIT 500
`;

async function fetchCandidates() {
  const url = new URL(ENDPOINT);
  url.searchParams.set("query", QUERY);
  url.searchParams.set("format", "json");

  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/sparql-results+json",
          "User-Agent": USER_AGENT,
        },
        signal: AbortSignal.timeout(45000),
      });
      if (response.ok) return await response.json();
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 6) {
        throw new Error("Wikidata returned HTTP " + response.status);
      }
      const retryAfter = Number(response.headers.get("retry-after") || 0);
      await sleep(Math.max(retryAfter * 1000, attempt * 4000));
    } catch (error) {
      if (attempt === 6) throw error;
      await sleep(attempt * 4000);
    }
  }
  throw new Error("Unable to retrieve candidate classes");
}

async function main() {
  const result = await fetchCandidates();
  const bindings = result?.results?.bindings || [];
  const candidates = [];
  const seen = new Set();

  for (const row of bindings) {
    const iri = row.class?.value || "";
    const label = row.classLabel?.value || "";
    const match = iri.match(/\/entity\/(Q[1-9]\\d*)$/);
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    candidates.push({
      qid: match[1],
      label,
      source: "wikidata",
      sourceUrl: iri,
      reviewStatus: "class_candidate_unreviewed",
      note: "Direct subclass candidate of school (Q3914) only; this bounded discovery is not a complete global education-class inventory. Verify meaning and scope before use.",
    });
  }

  await writeFile(OUTPUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    candidateCount: candidates.length,
    queryLimit: 500,
    discoveryScope: "direct subclasses of Wikidata school (Q3914)",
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

main().catch((error) => {
  console.error("Class discovery stopped:", error.message);
  process.exitCode = 1;
});
