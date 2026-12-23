#!/usr/bin/env node
/**
 * Discover candidate Wikidata education-institution classes for human review.
 *
 * This is a research-only step: it does NOT export institution records,
 * assign education levels, approve entities, create SQL, or write to D1.
 *
 * Usage:
 *   node education-service/import/wikidata-education-class-discovery.mjs [output.json]
 */
import { writeFile } from "node:fs/promises";

const ENDPOINT = "https://query-next.wikidata.org/sparql";
const OUTPUT = process.argv[2] || "wikidata-education-class-candidates.json";
const USER_AGENT = "GBD-Education-Directory-Research/1.0 (open data class discovery)";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const QUERY = `
SELECT DISTINCT ?class ?classLabel WHERE {
  {
    ?class wdt:P279* wd:Q3914.
  }
  UNION
  {
    ?class rdfs:label ?matchedLabel.
    FILTER(LANG(?matchedLabel) = "en")
    FILTER(REGEX(STR(?matchedLabel),
      "school|college|polytechnic|vocational|technical institute|trade school|kindergarten|primary education|secondary education|elementary",
      "i"))
  }
  ?class rdfs:label ?classLabel.
  FILTER(LANG(?classLabel) = "en")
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
        signal: AbortSignal.timeout(90000),
      });
      if (response.ok) return await response.json();
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 6) {
        throw new Error("Wikidata returned HTTP " + response.status);
      }
      const retryAfter = Number(response.headers.get("retry-after") || 0);
      await sleep(Math.max(retryAfter * 1000, attempt * 5000));
    } catch (error) {
      if (attempt === 6) throw error;
      await sleep(attempt * 5000);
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
      note: "Candidate class only; verify its meaning and scope before using it for institution export or education-level classification.",
    });
  }

  await writeFile(OUTPUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    candidateCount: candidates.length,
    queryLimit: 500,
    candidates,
    safety: {
      institutionsExported: false,
      educationLevelsAssigned: false,
      recordsApproved: false,
      databaseWritten: false,
    },
  }, null, 2) + "\n", "utf8");

  process.stdout.write("Saved " + candidates.length +
    " unreviewed class candidates to " + OUTPUT +
    ". No institutions were exported and no database was changed.\n");
}

main().catch((error) => {
  console.error("Class discovery stopped:", error.message);
  process.exitCode = 1;
});
