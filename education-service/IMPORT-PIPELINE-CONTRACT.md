# GBD Education Directory — Import Pipeline Contract

Status: review-stage design. This is a source-neutral contract, not a live importer and not proof that records have been imported.

## 1. Pipeline stages

1. **Acquire** a permitted source release or official register export. Save its licence, attribution terms, source URL, release identifier and retrieval date.
2. **Preserve** the raw source file unchanged in a versioned staging location. Never treat a transformed file as the original source.
3. **Normalize** each source row into the canonical record shape below. Keep the original source identifier and source payload reference.
4. **Validate** each row. Valid rows proceed; invalid or ambiguous rows are written to a rejection report with a reason.
5. **Preview** counts by country, institution type, duplicate key, missing required fields and proposed updates. No database writes during preview.
6. **Review** the preview and approve a bounded batch.
7. **Import** only into the review D1 database. Use stable source identity for idempotency and bounded D1 batches.
8. **Verify** inserted, updated, unchanged, rejected and duplicate counts; run representative search tests.
9. **Publish coverage metadata** only after successful verification. Do not imply worldwide completeness.

## 2. Canonical normalized record

Each adapter should produce the same logical object before database mapping:

- `source_name`: stable source key, such as `official_register_x`
- `source_record_id`: stable identifier assigned by that source
- `source_record_url`: URL of the individual source record, when available
- `source_release_id`: release/version identifier, when available
- `source_licence`: licence or documented reuse basis
- `retrieved_at`: ISO-8601 UTC timestamp
- `source_updated_at`: source-provided update timestamp, nullable
- `canonical_name`: non-empty institution name
- `alternate_names`: array of source-provided aliases
- `institution_type`: one of `primary_school`, `secondary_school`, `college`, `university`, `technical_vocational`, `other`
- `education_levels`: array of supported education levels
- `country_code`: valid ISO 3166-1 alpha-2 code when known
- `country_name`: source-supported country name
- `admin_region`, `locality`, `address`: nullable source-supported location
- `website`, `latitude`, `longitude`: nullable source-supported values
- `verification_status`: `unverified`, `source_confirmed`, or `authority_verified`
- `raw_record_ref`: pointer to the preserved source row or payload

The final SQL mapping must be written only after the live D1 schema audit confirms actual columns and constraints.

## 3. Validation rules

Reject a row from automatic import when:

- source name, source record ID, canonical name or reuse basis is missing;
- institution type cannot be mapped confidently;
- country code is malformed when supplied;
- latitude is outside -90..90 or longitude outside -180..180;
- the source marks the record as withdrawn/deleted and the source's meaning is not understood;
- the record appears to combine multiple institutions without a defensible campus/legal-entity rule.

Do not invent missing data. A missing optional address, website or coordinate is not itself a rejection reason.

## 4. Idempotency and conflict policy

The source identity key is the pair `(source_name, source_record_id)`. The eventual schema must enforce uniqueness for that pair or provide an equivalent safe mechanism.

- Re-importing an unchanged source row must produce no duplicate institution or source link.
- A changed source row must be recorded as a proposed update with a before/after audit.
- Empty values from a weaker source must never erase populated values from a stronger source.
- Do not merge two institutions solely because their names look similar.
- Potential duplicates across different sources go to a review queue unless a stable authoritative identifier proves they are the same entity.
- Preserve all source links when multiple permitted sources describe the same institution.

## 5. Bounded writes and recovery

- Start with small batches (for example, 50–100 normalized rows) and tune only after measuring review-database performance.
- Use prepared statements and D1 batch execution where statements can be safely grouped. D1 batch operations are transactional; do not add explicit `BEGIN`, `COMMIT` or `ROLLBACK` statements.
- Store a deterministic batch ID and source release ID so a retry can identify work already completed.
- On a failed batch, record the failure and retry only after inspecting the cause. Do not blindly replay non-idempotent writes.
- Keep source acquisition, normalization, preview and database write stages separate.

## 6. Required import report

For every batch, produce:

- source and release identifier;
- licence/reuse basis;
- retrieval timestamp;
- input row count;
- valid row count;
- inserted / updated / unchanged counts;
- rejected count and rejection reasons;
- duplicate candidates requiring review;
- destination database and environment;
- verification query results;
- operator approval reference.

## 7. Not yet implemented

This document does not create database tables, run SQL, import records, or deploy a Worker. The live D1 schema audit must be completed before a migration or importer can safely map this contract to existing tables.
