-- GBD education directory: initial schema.
-- Apply only to a newly created, dedicated NON-PRODUCTION D1 database.
-- This migration does not import any institution data.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS institutions (
  id TEXT PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  institution_type TEXT NOT NULL CHECK (
    institution_type IN ('school','college','university','technical_vocational','other')
  ),
  education_levels_json TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(education_levels_json)),
  country_code TEXT,
  country_name TEXT,
  admin_region TEXT,
  locality TEXT,
  latitude REAL,
  longitude REAL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active','closed','uncertain','under_review')
  ),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_institutions_country_type
  ON institutions(country_code, institution_type, status);

CREATE INDEX IF NOT EXISTS idx_institutions_normalized_name
  ON institutions(normalized_name);

CREATE TABLE IF NOT EXISTS institution_names (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  language_tag TEXT,
  name_type TEXT NOT NULL DEFAULT 'alternate' CHECK (
    name_type IN ('official','alternate','former','transliteration','abbreviation')
  ),
  UNIQUE(institution_id, normalized_name, name_type)
);

CREATE INDEX IF NOT EXISTS idx_institution_names_normalized
  ON institution_names(normalized_name);

CREATE TABLE IF NOT EXISTS institution_sources (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  source_name TEXT NOT NULL,
  source_record_id TEXT,
  source_url TEXT,
  licence_id TEXT NOT NULL,
  attribution_text TEXT,
  dataset_version TEXT,
  imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  source_updated_at TEXT,
  UNIQUE(source_name, source_record_id)
);

CREATE INDEX IF NOT EXISTS idx_institution_sources_institution
  ON institution_sources(institution_id);

CREATE TABLE IF NOT EXISTS institution_change_log (
  id TEXT PRIMARY KEY,
  institution_id TEXT REFERENCES institutions(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (
    action IN ('created','corrected','merged','split','closed','reopened','reviewed')
  ),
  actor_type TEXT NOT NULL CHECK (
    actor_type IN ('import','member','admin','system')
  ),
  actor_id TEXT,
  source_name TEXT,
  details_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(details_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_institution_change_log_institution
  ON institution_change_log(institution_id, created_at);

-- FTS5 is supported by Cloudflare D1. Search rows are maintained separately
-- so alternate names can be indexed without duplicating institution records.
CREATE VIRTUAL TABLE IF NOT EXISTS institution_search USING fts5(
  institution_id UNINDEXED,
  search_name,
  locality,
  admin_region,
  country_name,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS institutions_search_insert
AFTER INSERT ON institutions BEGIN
  INSERT INTO institution_search (
    institution_id, search_name, locality, admin_region, country_name
  ) VALUES (
    new.id, new.normalized_name, coalesce(new.locality, ''),
    coalesce(new.admin_region, ''), coalesce(new.country_name, '')
  );
END;

CREATE TRIGGER IF NOT EXISTS institutions_search_update
AFTER UPDATE OF canonical_name, normalized_name, locality, admin_region, country_name
ON institutions BEGIN
  DELETE FROM institution_search WHERE institution_id = old.id;
  INSERT INTO institution_search (
    institution_id, search_name, locality, admin_region, country_name
  ) VALUES (
    new.id, new.normalized_name, coalesce(new.locality, ''),
    coalesce(new.admin_region, ''), coalesce(new.country_name, '')
  );
  INSERT INTO institution_search (
    institution_id, search_name, locality, admin_region, country_name
  )
  SELECT n.institution_id, n.normalized_name,
         coalesce(i.locality, ''), coalesce(i.admin_region, ''),
         coalesce(i.country_name, '')
  FROM institution_names n
  JOIN institutions i ON i.id = n.institution_id
  WHERE n.institution_id = new.id;
END;

CREATE TRIGGER IF NOT EXISTS institution_names_search_insert
AFTER INSERT ON institution_names BEGIN
  INSERT INTO institution_search (
    institution_id, search_name, locality, admin_region, country_name
  )
  SELECT new.institution_id, new.normalized_name,
         coalesce(locality, ''), coalesce(admin_region, ''),
         coalesce(country_name, '')
  FROM institutions WHERE id = new.institution_id;
END;

CREATE TRIGGER IF NOT EXISTS institution_names_search_delete
AFTER DELETE ON institution_names BEGIN
  DELETE FROM institution_search
  WHERE institution_id = old.institution_id;
  INSERT INTO institution_search (
    institution_id, search_name, locality, admin_region, country_name
  )
  SELECT id, normalized_name, coalesce(locality, ''),
         coalesce(admin_region, ''), coalesce(country_name, '')
  FROM institutions WHERE id = old.institution_id;
  INSERT INTO institution_search (
    institution_id, search_name, locality, admin_region, country_name
  )
  SELECT institution_id, normalized_name,
         coalesce((SELECT locality FROM institutions WHERE id = institution_id), ''),
         coalesce((SELECT admin_region FROM institutions WHERE id = institution_id), ''),
         coalesce((SELECT country_name FROM institutions WHERE id = institution_id), '')
  FROM institution_names WHERE institution_id = old.institution_id;
END;
