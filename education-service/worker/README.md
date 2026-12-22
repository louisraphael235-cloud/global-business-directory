# GBD Education Search Worker

This is a separate, read-only API for the worldwide education directory. It is designed to run independently from the existing Geoapify global-search Worker and Firebase application.

## Safety boundary

- Bind only the dedicated **non-production** D1 database to the Worker variable `EDUCATION_DB`.
- Do not bind the production Firebase project or any existing GBD database.
- This Worker performs SELECT queries only. It has no import, update, delete, or account-management endpoint.
- No API key is required for D1 binding access.
- CORS permits preview subdomains matching `*.gbd-rebuild-preview.pages.dev`. Add any additional exact trusted origins through the `ALLOWED_ORIGINS` Worker variable, separated by commas. Do not use `*`.
- The endpoint returns only active institution records. Unknown school levels must remain unknown; this API does not guess primary or secondary classification.

## Configure in Cloudflare

1. Create a separate D1 database named `gbd-education-directory-review`.
2. Create a new Worker named `gbd-education-search-review`.
3. Paste `src/index.js` as the Worker entry-point.
4. In the Worker settings, add a D1 database binding:
   - Variable name: `EDUCATION_DB`
   - Database: `gbd-education-directory-review`
5. Do not deploy it to the production GBD domain yet.

Apply the SQL migration in `../migrations/0001_initial_education_directory.sql` to that review database only. Confirm the migration completed before testing this Worker.

## Endpoints

### Health

`GET /health`

Returns a small database connectivity check.

### Search

`GET /search?q=university`

Optional query parameters:

- `country=CA` — optional ISO alpha-2/alpha-3 code.
- `type=school|college|university|technical_vocational|other`
- `level=primary|secondary|tertiary` — exact value match against the stored JSON level array.
- `limit=1..50` — defaults to 20.

Search is worldwide when no country is supplied. The endpoint uses prepared statements, bounded input, a maximum result count, and quoted FTS tokens.

## Example checks

- `/health`
- `/search?q=university`
- `/search?q=primary%20school&country=CA`
- `/search?q=college&type=college&limit=10`

A successful health check proves only that the database binding is reachable. It does not prove that institution data has been imported or that search results are complete.

## Current status

Code prepared in the GBD review branch. No D1 database has been created or modified, no records have been imported, and no Worker has been deployed.
