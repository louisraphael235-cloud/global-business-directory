# Singapore MOE dataset — final review and approval checklist

**Status:** validated preview; awaiting explicit approval before any database write.  
**Environment:** GitHub review branch `review/education-autocomplete-only`; no D1 import, migration, Worker deployment, merge, or production publication has been performed.

## 1. Source and rights

- Publisher: Singapore Ministry of Education.
- Dataset: General information of schools.
- Dataset ID: `d_688b934f82c1059ed0a6993d2a829089`.
- API resource: `https://data.gov.sg/api/action/datastore_search?resource_id=d_688b934f82c1059ed0a6993d2a829089`.
- Dataset page: `https://data.gov.sg/datasets/d_688b934f82c1059ed0a6993d2a829089/view`.
- Reuse terms recorded by the source adapter: Singapore Open Data Licence 1.0 — `https://data.gov.sg/open-data-licence`.
- Required attribution must remain conspicuous in any later public presentation. GBD must not imply MOE endorsement. Re-check current dataset metadata, licence terms, and third-party/personal-data exclusions immediately before an import.

## 2. Latest complete preview

Artifact source: workflow run `51684444895`, commit `c4508217d448428d6b8b40dcf56ee41529be9e3c`.  
Retrieved at: `2026-12-24T23:13:56.300Z`.  
The API reported 337 total records and the fetch script confirmed that all 337 were returned.

| Check | Result |
|---|---:|
| Source rows reported | 337 |
| Rows returned | 337 |
| Preview rows | 337 |
| Valid preview rows | 337 |
| Rows needing review | 0 |
| Duplicate school names | 0 |
| Primary | 179 |
| Secondary | 133 |
| Mixed-level | 14 |
| Pre-university | 11 |

The category counts sum to 337. These are records in this particular source snapshot, not a claim that Singapore's full education system or every campus is represented.

## 3. Postal-code transformation

Four source values contain five digits. The preview builder now prefixes a zero to five-digit values and retains the unmodified input in `sourcePostalCode`:

| School | Source value | Preview value |
|---|---:|---:|
| Cantonment Primary School | 88256 | 088256 |
| CHIJ (Kellock) | 99757 | 099757 |
| CHIJ St. Theresa's Convent | 99138 | 099138 |
| Radin Mas Primary School | 99840 | 099840 |

This is a reversible formatting normalization, not a correction to the original source. The raw source value remains available for audit. Before any production import, verify these four final six-digit values against current official school address information; do not discard the source values.

## 4. Field mapping and privacy exclusions

The preview includes institution-level fields only:

- school name;
- website;
- street address and postal code;
- education-level classification;
- school type, nature, session, planning-area and zone descriptors;
- public telephone numbers and institutional email where supplied;
- public transport descriptors (MRT and bus);
- country code/name and source provenance / attribution.

The adapter excludes principal and vice-principal names, fax numbers, and mother-tongue fields. It does not geocode addresses or invent coordinates. Newly appearing, unreviewed source fields must not be added automatically.

Education-level mapping includes primary, secondary, mixed-level, and pre-university. Unknown values remain review errors rather than being guessed.

## 5. Automated checks

The latest workflow completed successfully on the review branch. It ran the builder tests, fetched the complete official dataset, generated the review-only preview, and uploaded the artifact.

The test suite covers level mapping, mixed-level labels, both spellings of centralized institute, five-digit postcode normalization with preservation of raw values, staff-field exclusion, preview limits, unknown levels, invalid postal codes, website normalization, and duplicate detection.

## 6. Conditions still required before any import

1. Re-check the live source dataset metadata, current schema, licence and attribution requirements.
2. Verify the four normalized postal codes against current official address sources.
3. Run the prepared read-only audit against the actual review D1 database and inspect its real schema, constraints and indexes.
4. Design and test the SQL mapping against that audited schema; do not assume columns or create tables in advance.
5. Produce a bounded import preview and idempotency/conflict report.
6. Obtain explicit approval for the specific review-database import batch.
7. Import only to the review database first, then reconcile inserted/updated/unchanged/rejected counts and test search.
8. Keep production deployment, merge and public release as separate approval decisions.

## 7. Current decision

**Technical preview validation: PASS.**  
**Source-field privacy filtering: implemented in the adapter and covered by tests.**  
**Production import readiness: NOT YET APPROVED.**

No database writes or deployment actions are authorized by this report. The next safe engineering task is the read-only D1 schema audit, followed by the four postal-code source checks. Global education coverage remains incomplete and must be reported by country, level, source and retrieval date.
