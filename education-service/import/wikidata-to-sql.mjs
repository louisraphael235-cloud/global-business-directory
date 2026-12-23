#!/usr/bin/env node
/**
 * GBD Wikidata staging-to-SQL importer.
 *
 * This tool does NOT contact Wikidata and does NOT write to D1.
 * It validates a reviewed JSONL export and creates SQL for a human-controlled
 * import into the dedicated review database.
 *
 * Usage: node wikidata-to-sql.mjs input.jsonl output.sql
 *
 * Each JSONL row:
 * {"qid":"Q123","name":"Example University","type":"university",
 *  "educationLevels":["tertiary"],"countryCode":"CA","countryName":"Canada",
 *  "region":"Ontario","city":"Toronto","latitude":43.65,"longitude":-79.38,
 *  "sourceUpdatedAt":null}
 *
 * Type and educationLevels must be explicitly reviewed. This script never
 * guesses them from a name. Missing geography is allowed; invalid values are
 * rejected. Duplicate QIDs in the input are rejected.
 *
 * Generated SQL intentionally contains no BEGIN/COMMIT because the Cloudflare
 * D1 web console rejects explicit transaction statements. Statements are
 * idempotent and may be safely re-run if a console execution is interrupted.
 */

import { readFile, writeFile } from "node:fs/promises";

const TYPES = new Set(["school", "college", "university", "technical_vocational", "other"]);
const LEVELS = new Set([
  "early_childhood", "primary", "lower_secondary", "upper_secondary",
  "secondary", "tertiary", "vocational", "adult", "unknown",
]);

function fail(message) {
  throw new Error(message);
}

function sqlString(value) {
  if (value === null || value === undefined || value === "") return "NULL";
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function sqlNumber(value, field, lineNumber) {
  if (value === null || value === undefined || value === "") return "NULL";
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(`Line ${lineNumber}: ${field} must be a finite number or null`);
  }
  return String(value);
}

function normalizeName(value) {
  return value.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("und")
    .trim()
    .replace(/\s+/g, " ");
}

function validate(row, lineNumber, seen) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    fail(`Line ${lineNumber}: expected a JSON object`);
  }
  if (typeof row.qid !== "string" || !/^Q[1-9]\d*$/.test(row.qid)) {
    fail(`Line ${lineNumber}: qid must look like Q123`);
  }
  if (seen.has(row.qid)) fail(`Line ${lineNumber}: duplicate Wikidata ID ${row.qid}`);
  seen.add(row.qid);

  if (typeof row.name !== "string" || row.name.trim().length < 2 || row.name.length > 300) {
    fail(`Line ${lineNumber}: name must contain 2 to 300 characters`);
  }
  if (!TYPES.has(row.type)) {
    fail(`Line ${lineNumber}: type must be explicitly reviewed and one of: ${[...TYPES].join(", ")}`);
  }

  const levels = row.educationLevels ?? [];
  if (!Array.isArray(levels) || levels.some((level) => typeof level !== "string" || !LEVELS.has(level))) {
    fail(`Line ${lineNumber}: educationLevels contains an unsupported value`);
  }

  const countryCode = row.countryCode ?? null;
  if (countryCode !== null && (typeof countryCode !== "string" || !/^[A-Z]{2,3}$/.test(countryCode))) {
    fail(`Line ${lineNumber}: countryCode must be an uppercase 2- or 3-letter code`);
  }

  for (const field of ["countryName", "region", "city"]) {
    if (row[field] !== undefined && row[field] !== null &&
        (typeof row[field] !== "string" || row[field].length > 160)) {
      fail(`Line ${lineNumber}: ${field} must be text up to 160 characters`);
    }
  }

  const latitude = row.latitude ?? null;
  const longitude = row.longitude ?? null;
  if (latitude !== null && (typeof latitude !== "number" || latitude < -90 || latitude > 90)) {
    fail(`Line ${lineNumber}: latitude is outside -90 to 90`);
  }
  if (longitude !== null && (typeof longitude !== "number" || longitude < -180 || longitude > 180)) {
    fail(`Line ${lineNumber}: longitude is outside -180 to 180`);
  }

  const sourceUpdatedAt = row.sourceUpdatedAt ?? null;
  if (sourceUpdatedAt !== null &&
      (typeof sourceUpdatedAt !== "string" || sourceUpdatedAt.length > 80)) {
    fail(`Line ${lineNumber}: sourceUpdatedAt must be text up to 80 characters or null`);
  }

  return {
    qid: row.qid,
    name: row.name.trim(),
    normalizedName: normalizeName(row.name),
    type: row.type,
    levels: [...new Set(levels)],
    countryCode,
    countryName: row.countryName ?? null,
    region: row.region ?? null,
    city: row.city ?? null,
    latitude,
    longitude,
    sourceUpdatedAt,
  };
}

async function main() {
  const [, , inputPath, outputPath] = process.argv;
  if (!inputPath || !outputPath) fail("Usage: node wikidata-to-sql.mjs input.jsonl output.sql");

  const raw = await readFile(inputPath, "utf8");
  const lines = raw.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) fail("Input file contains no records");

  const seen = new Set();
  const records = lines.map((line, index) => {
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      fail(`Line ${index + 1}: invalid JSON`);
    }
    return validate(parsed, index + 1, seen);
  });

  const statements = [
    "-- Generated by wikidata-to-sql.mjs; inspect before running.",
    "-- Source: Wikidata structured data; licence: CC0.",
    "-- Target only: dedicated GBD education review D1 database.",
    "-- No explicit transaction: Cloudflare D1 web console rejects BEGIN/COMMIT.",
    "-- Idempotent QID-based inserts; safe to re-run after an interrupted execution.",
    "PRAGMA foreign_keys = ON;",
  ];

  for (const record of records) {
    const id = sqlString("wd-" + record.qid);
    const sourceId = sqlString("src-wd-" + record.qid);
    const logId = sqlString("log-wd-" + record.qid);
    const levels = sqlString(JSON.stringify(record.levels));

    statements.push(
      `INSERT OR IGNORE INTO institutions (id, canonical_name, normalized_name, institution_type, education_levels_json, country_code, country_name, admin_region, locality, latitude, longitude, status) VALUES (${id}, ${sqlString(record.name)}, ${sqlString(record.normalizedName)}, ${sqlString(record.type)}, ${levels}, ${sqlString(record.countryCode)}, ${sqlString(record.countryName)}, ${sqlString(record.region)}, ${sqlString(record.city)}, ${sqlNumber(record.latitude, "latitude", 0)}, ${sqlNumber(record.longitude, "longitude", 0)}, 'active');`
    );

    statements.push(
      `INSERT OR IGNORE INTO institution_sources (id, institution_id, source_name, source_record_id, source_url, licence_id, attribution_text, dataset_version, source_updated_at) VALUES (${sourceId}, ${id}, 'wikidata', ${sqlString(record.qid)}, ${sqlString("https://www.wikidata.org/entity/" + record.qid)}, 'CC0-1.0', 'Wikidata structured data (CC0)', 'reviewed-export', ${sqlString(record.sourceUpdatedAt)});`
    );

    // Use reviewed rather than created: this remains truthful on safe re-runs
    // and does not depend on SQLite changes() state across D1 console batches.
    statements.push(
      `INSERT OR IGNORE INTO institution_change_log (id, institution_id, action, actor_type, source_name, details_json) SELECT ${logId}, ${id}, 'reviewed', 'import', 'wikidata', ${sqlString(JSON.stringify({ qid: record.qid, importer: "wikidata-to-sql.mjs" }))} WHERE EXISTS (SELECT 1 FROM institutions WHERE id = ${id}) AND EXISTS (SELECT 1 FROM institution_sources WHERE id = ${sourceId}) AND NOT EXISTS (SELECT 1 FROM institution_change_log WHERE id = ${logId});`
    );
  }

  statements.push("");
  await writeFile(outputPath, statements.join("\n"), "utf8");
  process.stdout.write(`Validated ${records.length} records. SQL written to ${outputPath}. No database was changed.\n`);
}

main().catch((error) => {
  console.error("Import preparation failed:", error.message);
  process.exitCode = 1;
});
