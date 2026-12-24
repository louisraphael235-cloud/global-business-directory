-- GBD education directory: read-only D1 schema audit
-- Run this against gbd-education-directory-review.
-- These statements inspect schema only; they do not modify data.

SELECT
  type,
  name,
  tbl_name,
  sql
FROM sqlite_master
WHERE type IN ('table', 'index', 'trigger')
  AND (
    name LIKE 'institution%'
    OR tbl_name LIKE 'institution%'
  )
ORDER BY type, name;

PRAGMA table_info(institutions);
PRAGMA table_info(institution_names);
PRAGMA table_info(institution_sources);
PRAGMA table_info(institution_change_log);

-- Check existing indexes and uniqueness rules.
PRAGMA index_list(institutions);
PRAGMA index_list(institution_names);
PRAGMA index_list(institution_sources);

-- Check current record counts without exposing institution details.
SELECT 'institutions' AS table_name, COUNT(*) AS row_count FROM institutions
UNION ALL
SELECT 'institution_names', COUNT(*) FROM institution_names
UNION ALL
SELECT 'institution_sources', COUNT(*) FROM institution_sources
UNION ALL
SELECT 'institution_change_log', COUNT(*) FROM institution_change_log;
