# GBD Presence Review Implementation

This package is review-branch-only and is not deployed.

## Data layout

- `presence/{uid}/connections/{connectionId}`: owner-managed private sessions.
- `presence/{uid}/settings`: owner-managed visibility preference.
- `presence/{uid}/public`: backend-managed minimal projection.

Parent reads and writes are denied. Rules grant access only at the specific child paths; this avoids Realtime Database rule cascading from exposing private siblings.

## Timing

The backend treats a connection as fresh for 90 seconds after its numeric `lastChanged` timestamp. Clients must refresh this timestamp every 30 seconds. Missing visibility settings retain the existing visible-by-default behavior. The client heartbeat migration is a separate required integration step; until it lands, this backend will correctly age out old clients rather than treating their initial timestamp as a permanent heartbeat.

## Consistency

Every trigger and cleanup operation recalculates public status in a transaction at the member parent, based on the latest stored settings and connections. Trigger event payloads are not used as authoritative state. Public records contain only `online` and `updatedAt`.

## Cleanup

The scheduled function scans at most 200 member records per minute using a resumable cursor and prunes expired sessions. This is a conservative review implementation; production-scale throughput and cost must be load-tested before release.

## Isolation

Use `firebase.presence-review.json` and the explicit demo project ID `demo-gbd-presence-review`. No production project alias, production rules file, Hosting deployment, or deploy workflow is changed by this package.

## Tests

- Pure backend logic: `npm run test:presence-core`
- RTDB/Functions emulator workflow: `npm run test:presence-review`

The client migration for `presence.js`, `home.html`, `members.html`, `member.html`, and `settings.html` is intentionally not included in this first backend commit.
