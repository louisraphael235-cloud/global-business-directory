#!/usr/bin/env node
/**
 * Fetches the first 500 official Singapore MOE records for review.
 * The builder caps output at 500. This script never writes to D1.
 */
import { buildSingaporeMoePreview } from "./singapore-moe-preview-builder.js";
const RESOURCE_ID = "d_688b934f82c1059ed0a6993d2a829089";
const API_URL = new URL("https://data.gov.sg/api/action/datastore_search");
API_URL.searchParams.set("resource_id", RESOURCE_ID);
API_URL.searchParams.set("limit", "500");
async function main() {
  const response = await fetch(API_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`data.gov.sg returned HTTP ${response.status}`);
  const payload = await response.json();
  if (!payload || payload.success !== true || !payload.result) throw new Error("The official dataset API did not return a successful result.");
  const result = payload.result;
  if (!Array.isArray(result.records)) throw new Error("The official dataset response did not contain a records array.");
  const preview = buildSingaporeMoePreview(result.records, {
    retrievedAt: new Date().toISOString(),
    datasetUpdatedAt: result.last_modified || result.metadata_modified || null,
    sourceRowCount: Number.isInteger(result.total) ? result.total : null,
    maxPreviewRows: 500,
  });
  preview.datasetMetadata.apiUrl = API_URL.toString();
  preview.datasetMetadata.apiTotalRecords = Number.isInteger(result.total) ? result.total : null;
  preview.datasetMetadata.apiFields = Array.isArray(result.fields) ? result.fields.map((field) => field.id).filter(Boolean) : [];
  preview.datasetMetadata.completeDatasetFetched = result.records.length === result.total;
  if (preview.datasetMetadata.completeDatasetFetched !== true) {
    throw new Error(`Incomplete source fetch: received ${result.records.length} of ${result.total} records. No preview artifact will be produced.`);
  }
  process.stdout.write(JSON.stringify(preview, null, 2) + "\\n");
}
main().catch((error) => { process.stderr.write(`Singapore MOE preview failed: ${error.message}\\n`); process.exitCode = 1; });
