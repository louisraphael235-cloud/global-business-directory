#!/usr/bin/env node
/**
 * Resumable, review-only enrichment of Wikidata university candidates.
 * Existing valid output rows are retained and skipped on subsequent runs.
 * Usage: node wikidata-enrich.mjs [input.jsonl] [output.jsonl]
 */
import { readFile, writeFile, appendFile } from "node:fs/promises";

const input = process.argv[2] || "wikidata-universities-raw.jsonl";
const output = process.argv[3] || "wikidata-universities-enriched.jsonl";
const endpoint = "https://query-next.wikidata.org/sparql";
const rows = (await readFile(input, "utf8")).split(/\r?\n/).filter(Boolean).map((line, i) => {
  try { return JSON.parse(line); } catch { throw new Error(`Invalid JSON at input line ${i + 1}`); }
});
const valid = rows.filter(r => /^Q[1-9][0-9]*$/.test(String(r.qid || "")));
const completed = new Map();
const batchSize = 75;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  const saved = (await readFile(output, "utf8")).split(/\r?\n/).filter(Boolean);
  for (const [i, line] of saved.entries()) {
    let row;
    try { row = JSON.parse(line); } catch { throw new Error(`Invalid JSON in existing output line ${i + 1}; preserve a backup and repair before resuming.`); }
    if (!/^Q[1-9][0-9]*$/.test(String(row.qid || "")) || !row.enrichment || !["metadata_found", "type_missing", "lookup_missing"].includes(row.enrichment.status)) {
      throw new Error(`Invalid/incomplete existing enrichment row ${i + 1}; preserve a backup and repair before resuming.`);
    }
    completed.set(row.qid, row);
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

function escapeQid(qid) {
  if (!/^Q[1-9][0-9]*$/.test(qid)) throw new Error("Unsafe QID");
  return "wd:" + qid;
}

async function fetchBatch(batch, attempt = 1) {
  const values = batch.map(r => escapeQid(r.qid)).join(" ");
  const query = `
SELECT ?item
 (GROUP_CONCAT(DISTINCT ?typeLabel; separator=" | ") AS ?types)
 (GROUP_CONCAT(DISTINCT ?countryLabel; separator=" | ") AS ?countries)
 (GROUP_CONCAT(DISTINCT ?countryCode; separator=" | ") AS ?countryCodes)
 (GROUP_CONCAT(DISTINCT ?adminLabel; separator=" | ") AS ?administrativeAreas)
 (SAMPLE(?coord) AS ?coordinates)
WHERE {
 VALUES ?item { ${values} }
 OPTIONAL { ?item wdt:P31 ?type . ?type rdfs:label ?typeLabel . FILTER(LANG(?typeLabel)="en") }
 OPTIONAL {
   ?item wdt:P17 ?country .
   ?country rdfs:label ?countryLabel . FILTER(LANG(?countryLabel)="en")
   OPTIONAL { ?country wdt:P297 ?countryCode }
 }
 OPTIONAL { ?item wdt:P131 ?admin . ?admin rdfs:label ?adminLabel . FILTER(LANG(?adminLabel)="en") }
 OPTIONAL { ?item wdt:P625 ?coord }
}
GROUP BY ?item
`;
  const url = endpoint + "?query=" + encodeURIComponent(query) + "&format=json";
  try {
    const response = await fetch(url, {
      headers: { "Accept": "application/sparql-results+json", "User-Agent": "GBD-Education-Directory/1.0 (review-only enrichment)" },
      signal: AbortSignal.timeout(90000)
    });
    if (!response.ok) throw new Error(`Wikidata HTTP ${response.status}`);
    const data = await response.json();
    const result = new Map();
    for (const binding of data.results.bindings) {
      const qid = binding.item.value.split("/").pop();
      result.set(qid, {
        wikidataTypes: binding.types?.value?.split(" | ").filter(Boolean) || [],
        countries: binding.countries?.value?.split(" | ").filter(Boolean) || [],
        countryCodes: binding.countryCodes?.value?.split(" | ").filter(Boolean) || [],
        administrativeAreas: binding.administrativeAreas?.value?.split(" | ").filter(Boolean) || [],
        coordinates: binding.coordinates?.value || null
      });
    }
    return result;
  } catch (error) {
    if (attempt >= 5) throw new Error(`Batch starting ${batch[0]?.qid} failed after retries: ${error.message}`);
    await sleep(Math.min(30000, 2000 * (2 ** (attempt - 1))));
    return fetchBatch(batch, attempt + 1);
  }
}

const pending = valid.filter(row => !completed.has(row.qid));
console.log(`Loaded ${completed.size} completed records; ${pending.length} remain.`);

for (let i = 0; i < pending.length; i += batchSize) {
  const batch = pending.slice(i, i + batchSize);
  const metadata = await fetchBatch(batch);
  const lines = batch.map(row => {
    const data = metadata.get(row.qid);
    const enrichment = data
      ? { ...data, status: data.wikidataTypes.length ? "metadata_found" : "type_missing" }
      : { status: "lookup_missing", wikidataTypes: [], countries: [], countryCodes: [], administrativeAreas: [], coordinates: null };
    const enrichedRow = { ...row, enrichment };
    completed.set(row.qid, enrichedRow);
    return JSON.stringify(enrichedRow);
  });
  await appendFile(output, lines.join("\n") + "\n", "utf8");
  console.log(`Saved ${completed.size} / ${valid.length} enriched records.`);
  await sleep(1200);
}

const enriched = rows.map(row => completed.get(row.qid) || {
  ...row,
  enrichment: { status: "invalid_qid", wikidataTypes: [], countries: [], countryCodes: [], administrativeAreas: [], coordinates: null }
});
const summary = {
  inputRecords: rows.length,
  validQids: valid.length,
  recordsWithMetadata: enriched.filter(r => r.enrichment?.status === "metadata_found").length,
  recordsMissingType: enriched.filter(r => r.enrichment?.status === "type_missing").length,
  lookupMissing: enriched.filter(r => r.enrichment?.status === "lookup_missing").length,
  invalidQids: enriched.filter(r => r.enrichment?.status === "invalid_qid").length,
  recordsWithCountry: enriched.filter(r => r.enrichment?.countries?.length).length,
  recordsWithCountryCode: enriched.filter(r => r.enrichment?.countryCodes?.length).length,
  recordsWithCoordinates: enriched.filter(r => r.enrichment?.coordinates).length,
  importApproved: 0,
  note: "Wikidata metadata is unverified source data. No automatic approval or database import occurs."
};
await writeFile(output.replace(/\.jsonl$/i, "-summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
