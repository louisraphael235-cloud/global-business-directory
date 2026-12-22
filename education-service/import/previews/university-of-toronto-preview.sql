-- REVIEW ONLY: one-record Wikidata import preview.
-- Generated for sample-university-of-toronto.jsonl.
-- Do NOT run until the importer output has been reviewed and approved.
-- Target: gbd-education-directory-review only.
PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;

INSERT OR IGNORE INTO institutions (
  id, canonical_name, normalized_name, institution_type,
  education_levels_json, country_code, country_name,
  admin_region, locality, latitude, longitude, status
) VALUES (
  'wd-Q180865',
  'University of Toronto',
  'university of toronto',
  'university',
  '["tertiary"]',
  'CA',
  'Canada',
  'Ontario',
  'Toronto',
  43.661667,
  -79.395,
  'active'
);

INSERT INTO institution_change_log (
  id, institution_id, action, actor_type, source_name, details_json
)
SELECT
  'log-wd-Q180865',
  'wd-Q180865',
  'created',
  'import',
  'wikidata',
  '{"qid":"Q180865","importer":"wikidata-to-sql.mjs"}'
WHERE changes() > 0;

INSERT OR IGNORE INTO institution_sources (
  id, institution_id, source_name, source_record_id, source_url,
  licence_id, attribution_text, dataset_version, source_updated_at
) VALUES (
  'src-wd-Q180865',
  'wd-Q180865',
  'wikidata',
  'Q180865',
  'https://www.wikidata.org/entity/Q180865',
  'CC0-1.0',
  'Wikidata structured data (CC0)',
  'reviewed-export',
  NULL
);

-- Preview verification: expected one institution, one source, one change log.
SELECT
  (SELECT COUNT(*) FROM institutions WHERE id = 'wd-Q180865') AS institution_count,
  (SELECT COUNT(*) FROM institution_sources WHERE source_name = 'wikidata' AND source_record_id = 'Q180865') AS source_count,
  (SELECT COUNT(*) FROM institution_change_log WHERE id = 'log-wd-Q180865') AS change_log_count;

-- Roll back: this file is a validation preview, not an approved import.
ROLLBACK;
