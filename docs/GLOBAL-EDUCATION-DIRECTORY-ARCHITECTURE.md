# GBD Worldwide Education Directory — Architecture

Status: design specification only. No database has been created, no external dataset has been imported, and no production service has been changed.

## Goals

Build a durable, worldwide education search service for GBD profile fields:
- Primary school
- Secondary school
- College
- University
- Technical and vocational institution

The service must not depend on a temporary free API or a country-specific hard-coded list. It must support multiple independently licensed data sources, provenance, corrections, deduplication, and periodic updates.

## Existing infrastructure findings

- The review branch's `.firebaserc` sets the default Firebase project to `global-business-director-7b2ee`, which is the existing production project. Do not use the default Firebase CLI target for bulk education imports.
- The current `firebase.json` deploys the repository root as Firebase Hosting public content. Do not add an education dataset to the public site directory.
- The existing `gbd-global-search` Worker currently handles Geoapify autocomplete. Keep city, address, and company autocomplete unchanged while the education service is developed separately.
- The profile editor already calls the Worker with `kind=school` for primary/secondary school and `kind=university` for university/college.

## Proposed architecture

Use a separate Cloudflare D1 database for the education directory, accessed only through a dedicated Cloudflare Worker endpoint. Keep it separate from GBD's existing Firebase user, messaging, and business data.

Reasons:
- D1 is SQLite-compatible and supports FTS5 full-text search.
- A Worker can use a D1 binding and parameterized SQL queries.
- D1 supports versioned SQL migrations and documented data import/export workflows.
- The education index is a read-heavy directory, distinct from private member data.

This is a proposed design, not a claim that a D1 database or binding already exists. Create a dedicated non-production database first; never point setup commands at an existing production database by default.

## Initial data model

### institutions

- `id`: stable GBD identifier
- `canonical_name`: institution's preferred display name
- `normalized_name`: normalized search form
- `institution_type`: school, college, university, technical_vocational, other
- `education_levels`: structured list where known (primary, lower_secondary, upper_secondary, tertiary, vocational)
- `country_code`: ISO 3166-1 alpha-2 where known
- `country_name`
- `admin_region`
- `locality`
- `latitude`, `longitude`: optional
- `status`: active, closed, uncertain, under_review
- `created_at`, `updated_at`

### institution_names

Store alternate names, local-language names, transliterations, abbreviations, and former names. Each name must point to its institution and include a language tag and name type.

### institution_sources

Store source name, source record identifier, source URL where available, licence identifier, attribution text, import timestamp, source update timestamp, and the exact source dataset/version. Never discard provenance.

### institution_change_log

Record corrections, merges, splits, review decisions, actor/source, and timestamps. Do not silently overwrite source facts.

## Search behaviour

- Search by institution name and alternate names, without a country restriction by default.
- Allow an optional country filter only when the member chooses one.
- Return a small ranked result set with institution name, locality, region, country, and type.
- Use FTS5 for token and phrase matching; add prefix matching for partial typing.
- Normalize Unicode consistently while preserving original display names.
- Deduplicate by source identifiers first, then carefully reviewed name/location matches. Do not merge institutions solely because their names match.
- Primary and secondary classifications must be inferred only when source evidence supports them. If level is unknown, display “School — level not specified”; do not guess.
- Keep manual entry available when no reliable match exists.
- Escape and parameterize all user search input. Apply query length limits, result limits, rate limits, and CORS allowlists.

## Data-source and licensing rules

- Prefer authoritative national education registers and openly licensed datasets where available.
- Wikidata structured data may be considered under its CC0 terms, retaining provenance as good practice.
- OpenStreetMap-derived database contents must be kept with clear ODbL provenance and the required attribution/share-alike handling. Do not mix OSM-derived records into a closed proprietary database in a way that evades ODbL obligations.
- Do not import a dataset until its licence, commercial-use permission, redistribution obligations, update policy, and coverage are checked.
- No single source should be described as complete worldwide. Track coverage and freshness by country and source.

## Operations and safeguards

1. Create a dedicated non-production D1 database, separate from all existing GBD production resources.
2. Add versioned SQL migrations and FTS indexes.
3. Build a repeatable import pipeline that validates records, logs source versions, handles retries, and produces import reports.
4. Test representative queries from multiple continents and test unknown education levels, duplicate candidates, diacritics, non-Latin names, and empty results.
5. Measure database size, search latency, import duration, and data freshness.
6. Add scheduled incremental updates only where the source provides a permitted and reliable update mechanism.
7. Connect the profile editor only after endpoint tests pass. Keep Geoapify fallback and manual entry.
8. Deploy to production only after explicit approval and a verified rollback plan.

## Acceptance criteria

- No country is hard-coded as the default.
- No unlicensed source is imported.
- Every imported record has traceable provenance.
- School levels are never guessed from a generic school tag.
- Duplicate records are not silently merged.
- Search works for partial names, alternate names, accents, and non-Latin scripts where source data supports them.
- Failure of the education service does not break the profile editor or existing Geoapify searches.
- Production Firebase and existing Worker behaviour remain unchanged during development.
