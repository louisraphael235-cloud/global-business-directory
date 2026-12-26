# GBD education directory: source catalogue and reuse decisions

Status: research and source assessment only. No records are imported by this document.

## Purpose

Build a durable, multi-country directory for primary schools, secondary schools, colleges, and universities. Each imported record must retain its source, licence/permission, retrieval date, and verification status. Coverage must be reported honestly by country and education level.

## Sources assessed

| Source | Geography and level | Access / reuse | GBD decision |
|---|---|---|---|
| EDTEF Open Data API | Nigeria; verified secondary schools; provider says coverage includes all 36 states and the FCT and grows as checks are completed | CC BY 4.0; commercial use allowed with attribution to “EDTEF school directory (edtef.org)”. Free API key required; published free plan is 10 requests/second and 10,000/day. | **Candidate for first controlled import**, after obtaining an API key, reviewing current API terms, testing pagination/CSV, and recording retrieval date. Do not describe its coverage as every Nigerian school. |
| IAU World Higher Education Database (WHED) | International; recognised/accredited higher-education institutions meeting WHED inclusion criteria | IAU states it holds intellectual-property rights and copying all or substantial parts is not allowed without prior consent. Public search access is not bulk-reuse permission. | **Do not bulk copy or scrape.** Seek written bulk-data licence/permission. Can use as a manual verification/reference source within its terms. |
| Wikidata | International; universities and some primary/secondary schools, depending on community-maintained coverage | Wikidata structured data is generally CC0; individual statements can vary in quality and completeness. | **Supplementary discovery source**, not an accreditation authority. Validate institution type, country, active status, and duplicate candidates against official sources where possible. Preserve QID and retrieval metadata. |
| UNESCO Institute for Statistics (UIS) Data Browser/API/BDDS | International education statistics and indicators | UIS encourages reuse of publicly available data subject to its terms and attribution requirements. | **Not an institution directory.** Use only for country/education-system context and statistics, not to generate school names. |
| UNICEF–ITU Giga Maps | Multi-country school locations; official government data, open sources such as OSM, and Giga-derived mapping. Giga reports more than 2.1 million mapped schools across many countries. | Giga Maps has public map access and API download tooling, but programmatic API access may require a Giga-issued token. The Giga documentation describes CC BY 4.0 for its connectivity data; this must not be assumed to cover every underlying school-location record or third-party contribution. | **High-priority global candidate.** Request API access and written confirmation of reuse rights for school identity/location fields, including source-level restrictions and attribution. Import only records whose rights are explicit. Treat mapped location as discovery evidence, not proof of accreditation or current operation. |\n| Singapore Ministry of Education – General information of schools | Singapore; official school directory with school names, addresses, websites, and contact fields. | Dataset is published on data.gov.sg under the Singapore Open Data Licence, which permits commercial reuse and adaptation with conspicuous attribution. Third-party rights and personal data are excluded. | **Good controlled country pilot** for Singapore primary/secondary school coverage after checking the latest dataset schema and whether each field is within the government licence. |\n| openAFRICA / eHealth Africa Nigerian school datasets | Nigeria; older secondary-school datasets, including a dataset labelled Nigerian Secondary Schools | Dataset pages expose GeoJSON resources and metadata, but the specific dataset licence, source date, and present-day completeness need inspection. | **Hold for review.** Do not import until the exact resource licence and source provenance are confirmed. |

## First implementation sequence

1. Obtain an EDTEF API key through its official developer registration. Keep the key in a secret store; never commit it to the repository or expose it in browser code.
2. Test the API's states endpoint, paginated directory endpoint, and CSV endpoint with a small sample. Confirm response fields, pagination totals, update metadata, and API terms.
3. Build a source-specific adapter that converts EDTEF fields into the GBD staging format. Store source name, source record ID, source URL, licence identifier, required attribution, retrieval timestamp, and raw source reference.
4. Import only a small reviewed sample into staging first. Compare names and locations, inspect duplicates, and verify that attribution is visible in the source metadata.
5. Expand in bounded batches only after the live D1 schema audit is complete and the staging preview is approved.

## Source-specific constraints

- EDTEF records are verified by the provider using checks such as calls, visits, state ministry lists, or official documents. Store this as provider-reported verification, not as a GBD independent verification.
- EDTEF's published licence is CC BY 4.0. GBD must provide attribution and a link to the source, identify modifications where appropriate, and retain licence information with imported records.
- WHED's authoritative status does not grant GBD permission to reproduce its database. Obtain permission before any bulk transfer.
- Wikidata coverage is uneven. A record's existence on Wikidata does not prove that a school is currently operating or officially recognised.
- UIS statistics describe education systems and outcomes; they are not individual institution records.


## Additional global-source findings

### UNICEF–ITU Giga Maps
Giga Maps is a strong global school-location discovery source. UNICEF–ITU describes its map as combining official government-partner data with open sources such as OpenStreetMap, and its public material reports more than two million mapped schools across many countries. The Giga Maps API downloader documentation identifies an all-schools endpoint and country-specific endpoint, but requires a bearer token. Separate Giga documentation says API access is provisioned through the Giga team / country focal point.

**Important rights boundary:** a Giga documentation page describes CC BY 4.0 for school connectivity data. That does not automatically establish that every school-location record, government contribution, OSM-derived record, or other third-party field can be republished by GBD under the same licence. Before importing, ask Giga to confirm the licence and attribution requirements for each field and source class. Until confirmed, use Giga for discovery and coverage assessment only.

### Singapore official school dataset
Singapore's Ministry of Education publishes a “General information of schools” dataset on data.gov.sg. The dataset page lists school name, website, address, postal code, and contact fields. The Singapore Open Data Licence permits commercial copying, distribution, modification, and adaptation, with a conspicuous source and licence notice. It excludes personal data and third-party rights not held by the agency.

This is a practical country pilot for testing a complete source-specific adapter and attribution display. Before import, inspect the current download and retain only fields covered by the dataset licence.

## Recommended pilot order

1. **Singapore MOE:** test one official country dataset with clear commercial reuse terms and required attribution.
2. **EDTEF Nigeria:** test secondary-school API import after an API key is obtained and its current fields/pagination are validated.
3. **Giga Maps:** request API access and explicit confirmation of school-location data reuse rights; do not assume connectivity-data licensing covers the whole school directory.
4. **Wikidata:** use as a supplementary gap-finder with independent verification, not as the authoritative source.

## Required source metadata for every imported row

- source_name
- source_record_id (when supplied)
- source_record_url (when supplied)
- source_release_or_version (when supplied)
- licence_identifier and licence_url
- attribution_text
- retrieved_at
- provider_verification_status (if supplied)
- gbd_review_status
- raw_source_reference

## Not yet completed

- No EDTEF API key has been created or stored.
- No live API sample has been fetched or validated.
- No school records have been imported.
- No D1 schema or migration has been changed.
- The existing D1 schema audit still needs to be run before staging tables or importer SQL are designed.

## Public references

- EDTEF developer overview: https://edtef.org/developers
- EDTEF API reference: https://edtef.org/developers/reference
- IAU WHED: https://iau.global/whed
- WHED terms and background: https://whed.net/Home2.html
- UNESCO UIS Data Browser: https://databrowser.uis.unesco.org/about
- Wikidata: https://www.wikidata.org/
- openAFRICA Nigeria secondary schools dataset: https://www.open.africa/en/dataset/nigerian-secondary-schools1
