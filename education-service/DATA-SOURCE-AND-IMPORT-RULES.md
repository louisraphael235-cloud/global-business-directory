# GBD Education Directory — Source and Import Rules

Status: review-stage implementation note. This document does not claim that any source has been imported or that worldwide coverage is complete.

## 1. Separate the education sectors

Keep these institution types distinct in the database and search API:

- `primary_school`
- `secondary_school`
- `college`
- `university`
- `technical_vocational`
- `other` (only when a source cannot safely map a record to a narrower type)

A school that spans multiple levels may have more than one education level, but it must remain one institution record unless the source identifies separate campuses or legal institutions.

## 2. Source priority

Use sources in this order, subject to their terms of use and permitted reuse:

1. National or regional education ministry / regulator registers for individual schools and postsecondary institutions.
2. Official intergovernmental or recognized institutional directories for their stated coverage.
3. Open datasets with explicit reuse terms and traceable provenance.
4. Wikidata as a supplementary discovery source only. Verify records against an authoritative source before marking them verified.

Potential starting sources:

- **IAU World Higher Education Database (WHED):** a major reference for recognized higher-education institutions. Confirm bulk-access availability, licence, attribution and redistribution terms before importing records. Do not scrape or redistribute restricted data.
- **European Commission education-services datasets:** useful for participating European countries. Inspect each release's metadata, source date and licence before import.
- **National official registers:** preferred for primary and secondary schools. Record the responsible authority and the register's update date.
- **UNESCO UIS:** use for country-level education statistics and context, not as an individual-school directory unless a specific dataset explicitly contains institution-level records.
- **Wikidata:** use only where its CC0 data and query limits permit. Keep the QID and source reference; do not treat presence in Wikidata as proof of current operation or accreditation.

## 3. Required provenance for every imported record

Every record must retain:

- source identifier (for example, a national school code, WHED ID or Wikidata QID)
- source name and source URL
- source licence / reuse basis
- date retrieved
- source record's last-updated date, when provided
- verification status: `unverified`, `source_confirmed`, or `authority_verified`

Do not publish a record as accredited, recognized or currently operating unless the source explicitly supports that claim.

## 4. Normalized institution fields

Map source records into the existing institution model without discarding original identifiers:

- canonical name and alternate names
- institution type and education levels
- ISO 3166-1 alpha-2 country code and country name
- administrative region and locality
- address, website, latitude and longitude when supplied
- parent institution / campus relationship when supplied
- operational status only when supported by the source
- provenance and verification metadata

Do not invent missing location, status, accreditation or contact details.

## 5. Import safety and repeatability

- Import in bounded batches; never depend on one large SPARQL request completing.
- Use stable source identifiers for idempotency. Re-running the same batch must not create duplicates.
- Keep raw source payloads or an auditable source snapshot outside the public search response.
- Validate required fields, category mapping, country codes and coordinates before writing.
- Send ambiguous mappings to a review queue rather than guessing.
- Record rejected rows and reasons; do not silently discard them.
- Preserve existing records and aliases. A new import must not overwrite better verified values with blank or weaker source values.
- Use explicit update rules and a change log for corrections and removals.
- Run import and search tests against the review database first. Do not deploy the Worker or merge/publish the website as part of an import.

## 6. Coverage reporting

Coverage must be reported by country, institution type, source and retrieval date. The public API must continue to say that search results represent indexed records only and do not guarantee complete worldwide coverage.

## 7. First implementation sequence

1. Audit the current D1 schema and identify where provenance and source identifiers belong.
2. Add a source registry and import-batch audit tables through a versioned migration.
3. Build a validator/normalizer that converts one source format at a time into the existing institution schema.
4. Test idempotent imports and conflict handling on a small review batch.
5. Expand country-by-country only after source terms and record quality are confirmed.
