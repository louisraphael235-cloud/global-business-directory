# GBD Presence Review Implementation

This package is review-branch-only and is not deployed.

## Data layout

- `presence/{uid}/connections/{connectionId}`: owner-managed private device sessions.
- `presence/{uid}/settings`: owner-managed visibility preference.
- `publicPresence/{uid}`: backend-managed projection containing `online`, `updatedAt`, and a monotonic `revision` used to reject out-of-order backend writes.

The private `presence` parent has no client read or write grant. Rules grant access only to the owner's connection and settings children. The separate `publicPresence` root is readable by authenticated members and has no client write grant.

## Timing

The backend treats a connection as fresh for 90 seconds after its numeric `lastChanged` timestamp. The client refreshes this timestamp every 30 seconds. Missing visibility settings preserve the existing visible-by-default behavior. Disabling visibility publishes an indistinguishable offline projection; it does not disclose whether a member is hidden or disconnected.

## Consistency

Connection and preference triggers recalculate from current private state inside a transaction. A monotonically increasing private revision is copied to the public projection with a transaction, preventing an older function invocation from overwriting a newer result. Trigger event payloads are not treated as authoritative state.

## Cleanup

The scheduled function scans at most 200 member records per minute using a resumable cursor and prunes expired sessions. This is a conservative review implementation; production-scale throughput and cost must be load-tested before release.

## Client integration

`presence.js` now watches only `publicPresence`, reads the owner's private settings, and refreshes the device heartbeat every 30 seconds. Existing Home, Members, and Member Profile consumers keep their callback interface and therefore use the safe public projection without reading private connections.

## Isolation

Use `firebase.presence-review.json` and the explicit demo project ID `demo-gbd-presence-review`. No production project alias, production rules file, Hosting deployment, or deploy workflow is changed by this package.

## Tests

- Pure backend logic: `npm run test:presence-core`
- RTDB rules and Functions integration: `npm run test:presence-review`

These checks use only Firebase emulators. No live database or production deployment is part of this work.
