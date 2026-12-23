# GBD Education Directory — Wikidata review pipeline

This pipeline prepares research material only. It does not publish records, approve institutions, or write to either the review or production database.

## Run the review workflow

1. Open the [Wikidata universities review workflow](https://github.com/louisraphael235-cloud/global-business-directory/actions/workflows/wikidata-universities-export-review.yml).
2. Select **Run workflow**.
3. Choose the maximum university-record count (50,000 is the current default).
4. Start the run and wait for it to finish successfully.
5. Open the run's Artifacts section and download `wikidata-universities-review-package`.

## Package contents

- `wikidata-education-class-candidates.json`: candidate Wikidata education classes for human review. A candidate is not automatically an approved institution type or education level.
- `wikidata-universities-raw.jsonl`: raw university instances from Wikidata.
- `wikidata-universities-qc-*`: quality-control outputs. Flags are review hints and may overlap.
- `wikidata-universities-enriched.jsonl`: available type labels, country, ISO country code, administrative area, and coordinates.
- `wikidata-universities-enriched-summary.json`: enrichment summary.

## Interpretation rules

- The current raw exporter is university-only (direct instances of Wikidata class Q3918). Class discovery is research for planning broader coverage; it does not yet export schools, colleges, polytechnics, or vocational institutions.
- Never infer primary, secondary, tertiary, or vocational level from an institution's name alone.
- Verify a candidate class's meaning, scope, and subclass relationships before adding it to an exporter.
- Wikidata is community-maintained and may be incomplete or inconsistent. Preserve source URL, license, and unreviewed status.
- Quality-control flags do not prove a record is wrong. Review duplicates, subunits, missing labels, and ambiguous entities individually.

## Safety boundary

The workflow creates downloadable artifacts only. It does not generate import SQL, approve entities, modify the review D1 database, or touch the live GBD Firebase project. Any later import must be a separate, explicitly reviewed step.
