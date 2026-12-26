# Singapore MOE school directory adapter specification

Status: specification only. This file does not fetch or import records and does not change the D1 schema.

## 1. Source identity

- Country: Singapore
- Publisher: Ministry of Education (MOE)
- Dataset: General information of schools
- Dataset ID: d_688b934f82c1059ed0a6993d2a829089
- Dataset page: https://data.gov.sg/datasets/d_688b934f82c1059ed0a6993d2a829089/view
- Data.gov.sg API guide: https://guide.data.gov.sg/developer-guide/api-overview
- Licence: Singapore Open Data Licence 1.0
- Licence URL: https://data.gov.sg/open-data-licence
- Publisher describes the dataset as updated annually. The current listing says 337 records and identifies primary, secondary, and pre-university schools.
- The dataset page currently identifies the data period as Jan–Dec 2026 and the next expected update as 15 Jan 2027. Always re-check the live metadata before each import.

## 2. Licence and attribution

The Singapore Open Data Licence permits commercial and non-commercial copying, distribution, modification, and adaptation, subject to its conditions. It requires a conspicuous source notice and a link to the current licence.

Required GBD attribution notice:

"Contains information from General information of schools, Ministry of Education (Singapore), accessed on [YYYY-MM-DD] from https://data.gov.sg/datasets/d_688b934f82c1059ed0a6993d2a829089/view, made available under the Singapore Open Data Licence version 1.0: https://data.gov.sg/open-data-licence."

Do not imply that MOE endorses GBD. Re-check the live licence and API terms before production use. The licence does not grant rights over personal data or third-party rights the agency cannot license.

## 3. Approved field mapping

Use only school-level directory fields needed to identify and contact an institution:

| Source field | GBD staging field | Rule |
|---|---|---|
| school_name | canonical_name | Required; trim whitespace; preserve official spelling |
| url_address | website_url | Optional; accept only valid http/https URLs |
| address | street_address | Optional; trim; do not infer coordinates |
| postal_code | postal_code | Optional; keep as text to preserve leading zeros |
| mainlevel_code | education_level | Map PRIMARY to primary; values beginning SECONDARY to secondary; JUNIOR COLLEGE / PRE-UNIVERSITY to pre-university; review unknown values |
| type_code | institution_type_detail | Optional source descriptor; retain original text |
| nature_code | school_gender_type | Optional source descriptor; retain original text |
| session_code | session_type | Optional source descriptor; retain original text |
| dgp_code | admin_area | Optional; retain original text |
| zone_code | region | Optional; retain original text |
| mrt_desc | nearest_transit | Optional; retain as descriptive text |
| bus_desc | bus_routes | Optional; retain as descriptive text |
| telephone_no | public_phone | Optional; keep as text; validate cautiously |
| telephone_no_2 | public_phone_alt | Optional; keep as text; validate cautiously |
| email_address | public_email | Optional; include only if clearly an institutional school contact; do not infer personal status |

All mapped values must be retained with the original source field name in staging metadata so that transformations can be audited.

## 4. Excluded fields

Do not import these fields into GBD's public directory:

- principal_name
- first_vp_name, second_vp_name, third_vp_name, fourth_vp_name, fifth_vp_name, sixth_vp_name
- fax_no and fax_no_2 unless a later product requirement and privacy review justify them
- mothertongue1_code, mothertongue2_code, mothertongue3_code
- sap_ind, autonomous_ind, gifted_ind, ip_ind unless a clear public product use is approved
- any unrecognised or newly added field until reviewed

Reason: GBD needs institution-level information, not named staff profiles. The Open Data Licence expressly excludes personal data and third-party rights that the agency cannot license. Do not treat a dataset's general open licence as blanket permission to republish every personal field.

## 5. Normalization and classification

- Set country_code to SG and country_name to Singapore.
- Preserve source name as supplied; create a separate normalized search key using case-folding, whitespace normalization, and punctuation normalization.
- Do not remove meaningful words such as "Primary", "Secondary", "Junior College", or campus identifiers from the canonical name.
- Map education levels only from the source's mainlevel_code. Unknown values go to review, not guessed categories.
- Keep source type/nature/session descriptors separate from GBD's canonical institution type.
- Do not geocode address strings during import. Coordinates remain null until obtained from a separately licensed and documented geocoding source.
- Do not infer that the institution is currently operating solely because it appears in this annual dataset. Record source retrieval date and provider status as "listed by source".

## 6. Duplicate and update policy

- Preferred source identity: (source_name = "data.gov.sg:MOE:general-information-of-schools", source_record_id).
- The dataset page does not guarantee a stable per-school record ID in the listed columns. Until a stable ID is confirmed, use a deterministic source key from the normalized school name plus country code, and flag potential collisions for review.
- Never use name alone as a global unique key.
- Compare website, postal code, address, and school name when detecting possible duplicates.
- If an existing GBD record has stronger independently verified data, do not overwrite it with blank or weaker source values.
- Record each import snapshot/version and change set. Do not silently delete records absent from a later annual file; mark them for review.

## 7. Import acceptance checks

Before any staging import:
1. Fetch current dataset metadata and verify publisher, dataset ID, update date, data period, licence, and resource URL.
2. Fetch the dataset sample and confirm actual column names match the reviewed mapping.
3. Count total rows and blank school names.
4. Confirm all rows have a usable school name and classify every mainlevel_code value.
5. Verify the exclusion list is applied; no staff names enter staging.
6. Check URL formats, postal codes, duplicate candidates, and source attribution metadata.
7. Produce a preview report and obtain approval before writing to the review D1 database.

Latest review-only pilot: all 337 source records were fetched and previewed; 337 passed builder validation, with no duplicate names or unmapped education levels. Four five-digit postal values were normalized by prefixing a zero while preserving each original source value; verify those four normalized values against current official address information before import. This full preview does not authorize a database write. Any later import must use small bounded batches according to the audited D1 schema. Do not create tables or run importer SQL until the live D1 schema audit is complete.

## 8. Required provenance for every row

- source_name
- source_record_id or documented deterministic source key
- source_record_url / dataset URL
- source_release_or_data_period
- licence_identifier = Singapore Open Data Licence 1.0
- licence_url
- attribution_text
- retrieved_at
- provider_verification_status = "listed by source"
- gbd_review_status
- original_source_fields (restricted to approved field whitelist)

## 9. Not yet done

- No live API request has been made by this adapter.
- No source CSV has been downloaded or parsed.
- No 10-row preview has been generated.
- No data has been imported.
- No D1 schema, migration, or production data has been changed.

This specification is ready for implementation after the live D1 schema audit and a fresh source metadata/API check.
