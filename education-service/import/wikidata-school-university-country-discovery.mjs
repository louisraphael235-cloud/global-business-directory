#!/usr/bin/env node
/**
 * Combined, review-only Wikidata discovery for primary schools, secondary
 * schools and universities. No approvals, SQL generation or database writes.
 * Usage: node wikidata-school-university-country-discovery.mjs [output-prefix] [max-per-category] [country-QID]
 */
import { appendFile, readFile, writeFile } from "node:fs/promises";

const ENDPOINT = "https://query-next.wikidata.org/sparql";
const PREFIX = process.argv[2] || "wikidata-school-university";
const MAX_PER_CATEGORY = Number(process.argv[3] || 30000);
const COUNTRY_QID = String(process.argv[4] || "").trim();
const PAGE_SIZE = 500;
const USER_AGENT = "GBD-Education-Directory-Research/2.0 (combined institution discovery)";
const CATEGORIES = [
  { key: "primary_school", label: "Primary school", classes: ["Q9842","Q20950067","Q11489401","Q10509148"] },
  { key: "secondary_school", label: "Secondary school", classes: ["Q159334","Q10947886","Q149566","Q113271152","Q10511371","Q10511378"] },
  { key: "university", label: "University", classes: ["Q3918"] }
];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cell = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';

function buildQuery(category, lastIri, countryQid) {
  const values = category.classes.map(q => "wd:" + q).join(" ");
  const cursor = lastIri ? 'FILTER(STR(?institution) > "' + lastIri.replace(/"/g, '\\"') + '")' : "";
  return `
SELECT ?institution
 (SAMPLE(?institutionLabel) AS ?name)
 (GROUP_CONCAT(DISTINCT STR(?instanceType); separator=" | ") AS ?instanceTypeQids)
 (GROUP_CONCAT(DISTINCT ?instanceTypeLabel; separator=" | ") AS ?instanceTypes)
 (GROUP_CONCAT(DISTINCT ?countryLabel; separator=" | ") AS ?countries)
 (GROUP_CONCAT(DISTINCT ?countryCode; separator=" | ") AS ?countryCodes)
 (GROUP_CONCAT(DISTINCT ?adminLabel; separator=" | ") AS ?administrativeAreas)
 (SAMPLE(?coord) AS ?coordinates)
WHERE {
 VALUES ?targetClass { ${values} }
 ?institution wdt:P31 ?instanceType.
 ?instanceType wdt:P279* ?targetClass.
 ${cursor}
 {
   { ?institution wdt:P17 ?matchedCountry. FILTER(?matchedCountry = wd:${countryQid}) }
   UNION
   {
     ?institution wdt:P131+ ?adminCountry.
     ?adminCountry wdt:P17 ?matchedCountry.
     FILTER(?matchedCountry = wd:${countryQid})
   }
 }
 OPTIONAL { ?institution wdt:P625 ?coord. }
 OPTIONAL {
   ?matchedCountry rdfs:label ?countryLabel. FILTER(LANG(?countryLabel)="en")
   OPTIONAL { ?matchedCountry wdt:P297 ?countryCode. }
 }
 OPTIONAL { ?institution wdt:P131 ?admin. ?admin rdfs:label ?adminLabel. FILTER(LANG(?adminLabel)="en") }
 ?institution rdfs:label ?institutionLabel. FILTER(LANG(?institutionLabel)="en")
 OPTIONAL { ?instanceType rdfs:label ?instanceTypeLabel. FILTER(LANG(?instanceTypeLabel)="en") }
}
GROUP BY ?institution
ORDER BY ?institution
LIMIT ${PAGE_SIZE}
`;
}

async function fetchPage(query, page) {
  const url = new URL(ENDPOINT);
  url.searchParams.set("query", query);
  url.searchParams.set("format", "json");
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/sparql-results+json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(90000)
      });
      if (response.ok) return await response.json();
      if (response.status !== 429 && response.status < 500) throw new Error("Wikidata HTTP " + response.status);
      if (attempt === 6) throw new Error("Wikidata HTTP " + response.status + " on page " + page);
      const retryAfter = Number(response.headers.get("retry-after") || 0);
      await sleep(Math.max(retryAfter * 1000, attempt * 5000));
    } catch (error) {
      if (attempt === 6 || String(error.message).startsWith("Wikidata HTTP 4")) throw error;
      await sleep(attempt * 5000);
    }
  }
  throw new Error("Unable to fetch page " + page);
}

async function main() {
  if (!/^Q[1-9][0-9]*$/.test(COUNTRY_QID)) throw new Error("A valid country Wikidata QID is required, for example Q145");
  if (!Number.isSafeInteger(MAX_PER_CATEGORY) || MAX_PER_CATEGORY < 1) {
    throw new Error("max-per-category must be a positive whole number");
  }
  const jsonlPath = PREFIX + "-raw.jsonl";
  const csvPath = PREFIX + "-raw.csv";
  const summaryPath = PREFIX + "-summary.json";
  await writeFile(jsonlPath, "", "utf8");
  const rows = [];
  const categoryCounts = {};
  const categoryDiagnostics = {};

  for (const category of CATEGORIES) {
    let lastIri = "";
    let count = 0;
    let pages = 0;
    let lastPageSize = 0;
    const seen = new Set();
    process.stdout.write("Starting " + category.label + " discovery.\n");
    while (count < MAX_PER_CATEGORY) {
      pages++;
      const result = await fetchPage(buildQuery(category, lastIri, COUNTRY_QID), pages);
      const bindings = result?.results?.bindings || [];
      lastPageSize = bindings.length;
      if (!bindings.length) break;
      const pageRows = [];
      for (const b of bindings) {
        const iri = b.institution?.value || "";
        const match = iri.match(/\/(Q[1-9]\d*)$/);
        if (!match || seen.has(match[1])) continue;
        seen.add(match[1]);
        const row = {
          qid: match[1],
          name: b.name?.value || "",
          category: category.key,
          categoryLabel: category.label,
          instanceTypeQids: (b.instanceTypeQids?.value || "").split(" | ").filter(Boolean),
          instanceTypes: (b.instanceTypes?.value || "").split(" | ").filter(Boolean),
          countries: (b.countries?.value || "").split(" | ").filter(Boolean),
          countryCodes: (b.countryCodes?.value || "").split(" | ").filter(Boolean),
          administrativeAreas: (b.administrativeAreas?.value || "").split(" | ").filter(Boolean),
          coordinates: b.coordinates?.value || null,
          source: "wikidata",
          sourceUrl: iri,
          license: "CC0-1.0",
          reviewStatus: "unreviewed",
          approved: false
        };
        pageRows.push(row);
        count++;
        lastIri = iri;
        if (count >= MAX_PER_CATEGORY) break;
      }
      if (pageRows.length) {
        await appendFile(jsonlPath, pageRows.map(x => JSON.stringify(x)).join("\n") + "\n", "utf8");
        rows.push(...pageRows);
      }
      process.stdout.write(category.key + " page " + pages + ": received " + bindings.length + ", saved " + pageRows.length + ", total " + count + "\n");
      if (bindings.length < PAGE_SIZE || count >= MAX_PER_CATEGORY) break;
      await sleep(1800);
    }
    categoryCounts[category.key] = count;
    categoryDiagnostics[category.key] = {
      classQids: category.classes, pages, lastPageSize,
      reachedRecordCap: count >= MAX_PER_CATEGORY,
      uniqueQids: seen.size
    };
    await sleep(2000);
  }

  const columns = ["qid","name","category","categoryLabel","instanceTypeQids","instanceTypes","countries","countryCodes","administrativeAreas","coordinates","source","sourceUrl","license","reviewStatus","approved"];
  const csv = [columns.join(","), ...rows.map(row => columns.map(key =>
    cell(Array.isArray(row[key]) ? row[key].join("; ") : row[key])
  ).join(","))].join("\n") + "\n";
  await writeFile(csvPath, csv, "utf8");
  const summary = {
    generatedAt: new Date().toISOString(),
    countryQid: COUNTRY_QID,
    totalRecords: rows.length,
    categoryCounts,
    categoryDiagnostics,
    uniqueQidsAcrossCategories: new Set(rows.map(r => r.qid)).size,
    source: "Wikidata",
    license: "CC0-1.0",
    recordsApproved: 0,
    educationLevelsAssigned: false,
    databaseWritten: false,
    note: "Country-filtered discovery results are unreviewed source candidates. Search includes direct P17 country links and P131+ administrative-area chains ending at an entity with P17 country. Institutions whose country and administrative hierarchy are both missing may still be missed. Category membership is a query-based screening hint, not verification of an operating institution or its education levels."
  };
  await writeFile(summaryPath, JSON.stringify(summary, null, 2) + "\n", "utf8");
  process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
}
main().catch(error => { console.error("Combined discovery failed:", error.message); process.exitCode = 1; });
