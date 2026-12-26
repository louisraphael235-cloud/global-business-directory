# Singapore MOE School Search Test Plan

**Status:** Automated source tests pass; live review Worker/D1 search checks have not yet been executed.  
**Scope:** Review branch only — Singapore MOE pilot records (337-row validated preview).  
**Safety:** This plan does not import records, change the D1 schema, deploy a Worker, merge the pull request, or publish production data.

## 1. Test environment

- Worker: `gbd-education-search-review`
- Database: `gbd-education-directory-review`
- Dataset: Singapore MOE “General information of schools”
- Expected preview: 337 records; 179 primary, 133 secondary, 14 mixed-level, 11 pre-university.
- Use the review Worker and review database only.

## 2. Search scenarios

| ID | Test | Input / action | Expected result |
|---|---|---|---|
| SG-01 | Exact school name | Search a known school by its full name | Matching school appears once with the canonical name. |
| SG-02 | Partial school name | Search a distinctive word from a school name | Relevant matches appear; no unrelated broad result set. |
| SG-03 | Case handling | Repeat a search using different letter case | Same relevant result is returned. |
| SG-04 | Whitespace handling | Search with leading/trailing or repeated spaces | Search behaves consistently; no duplicate result is created. |
| SG-05 | City/locality | Search using a locality present in the source record | School results are returned only if locality is indexed by the deployed review Worker. |
| SG-06 | Postal code | Search using a six-digit Singapore postal code | Matching school appears only if postal code is stored and searchable; otherwise record as a capability gap, not a pass. |
| SG-07 | Normalized postal code | Check the four normalized values listed below | Six-digit value is preserved for display/search and original five-digit source value remains in provenance. |
| SG-08 | Primary filter | Filter category to primary | Only primary-level schools are returned. |
| SG-09 | Secondary filter | Filter category to secondary | Only secondary-level schools are returned. |
| SG-10 | Mixed-level school | Search a known mixed-level record | School appears once and retains all applicable levels. |
| SG-11 | Pre-university | Search with category `pre-university` and alias `junior college` | Category is accepted and applies the pre-university education-level filter. Automated Worker test passes; live data behavior remains unverified. |
| SG-12 | Similar names | Search a shared name fragment used by multiple schools | Distinct schools remain distinct; results are not collapsed by name fragment. |
| SG-13 | Duplicate protection | Repeat the same query and inspect result IDs | No duplicate rows for the same institution in one response. |
| SG-14 | Details and provenance | Open a returned school record | Name, level, country, locality/address and source attribution match the approved MOE source mapping; excluded staff personal data is absent. |
| SG-15 | Empty result | Search a deliberately nonexistent school name | A clear empty state is returned; no fabricated suggestions. |
| SG-16 | Error handling | Temporarily use an invalid category or malformed query | Safe validation/error response; no database mutation. |

## 3. Postal-code normalization cases

| School | Source value | Normalized value |
|---|---:|---:|
| Cantonment Primary School | 88256 | 088256 |
| CHIJ (Kellock) | 99757 | 099757 |
| CHIJ St. Theresa’s Convent | 99138 | 099138 |
| Radin Mas Primary School | 99840 | 099840 |

The source value must remain available as `sourcePostalCode`; normalization must not overwrite source provenance.

## 4. Known implementation dependencies

These are not assumed to work until verified against the live review Worker and D1 schema:

1. City/locality search depends on the actual FTS/index definition.
2. Postal-code search depends on postal-code storage and indexing; the current Worker search query and response mapper do not include postal-code fields.
3. The `pre-university` category and aliases are implemented in the review-branch Worker and covered by an automated test. Live behavior against imported school rows remains unverified.
4. Mixed-level records must preserve every applicable level rather than being forced into only one category.

## 5. Execution record

For each test, record: **PASS / FAIL / BLOCKED**, query used, result count, sample result IDs, and notes. Do not record PASS based only on the preview builder; live checks require the review Worker and its actual D1 data.

| Test group | Status | Notes |
|---|---|---|
| Worker automated tests | PASS | 15/15 tests passed in CI; includes pre-university category and alias coverage. |
| Name search (SG-01–04) | Not run | Requires review Worker runtime checks against actual D1 data. |
| Locality/postal (SG-05–07) | BLOCKED | Requires confirmed schema and index coverage; postal-code search is not implemented in the current Worker query. |
| Level filters (SG-08–11) | Partially verified | Primary, secondary and pre-university logic are covered by Worker tests; live results and mixed-level data still require runtime checks. |
| Integrity/details (SG-12–16) | Not run | Requires review Worker runtime checks. |

## 6. Exit criteria

- No incorrect or duplicate school results.
- School names and levels match the approved source mapping.
- Postal normalization preserves raw source values.
- Unsupported fields are clearly documented rather than silently claimed as working.
- No import, schema mutation, deployment, merge, or production publication occurs as part of this test plan.
