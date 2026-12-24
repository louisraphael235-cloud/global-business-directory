-- GBD education directory: read-only D1 schema audit
-- Run this against gbd-education-directory-review.
-- These statements inspect schema only; they do not modify data.
-- Safe when some optional tables do not exist.

-- 1. Show all education-related tables, indexes, and triggers that exist.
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

-- 2. Show columns. A missing table returns an empty result, not an error.
PRAGMA table_info(institutions);
PRAGMA table_info(institution_names);
PRAGMA table_info(institution_sources);
PRAGMA table_info(institution_change_log);

-- 3. Show uniqueness/index rules. Missing tables return empty results.
PRAGMA index_list(institutions);
PRAGMA index_list(institution_names);
PRAGMA index_list(institution_sources);
PRAGMA index_list(institution_change_log);

-- 4. After section 1 confirms which tables exist, run count statements
-- only for those tables. Example:
-- SELECT 'institutions' AS table_name, COUNT(*) AS row_count FROM institutions;
-- SELECT 'institution_names' AS table_name, COUNT(*) AS row_count FROM institution_names;
-- SELECT 'institution_sources' AS table_name, COUNT(*) AS row_count FROM institution_sources;
-- SELECT 'institution_change_log' AS table_name, COUNT(*) AS row_count FROM institution_change_log;

-- Do not run INSERT, UPDATE, DELETE, CREATE, ALTER, or DROP statements
-- during this audit.
