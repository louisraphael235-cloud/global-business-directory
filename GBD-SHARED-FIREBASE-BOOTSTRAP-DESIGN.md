# GBD Shared Firebase Bootstrap — Design and Migration Plan

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Status: Design only. No application implementation in this commit.

## 1. Purpose

Provide one controlled Firebase entry point for the GBD member application and its separate admin application, so an isolated test build cannot silently connect to the live Firebase project.

This design applies only to the GBD test branch. QuizSpark is out of scope. The production branch and live GBD site must remain unchanged until the user explicitly approves a separately reviewed release.

## 2. Evidence this design must address

The repository inventory found 27 files that initialize Firebase or obtain Firebase services.

- The member-facing application has a default Firebase app in multiple pages and shared scripts.
- Admin pages use a named app instance, `GBD_ADMIN`, in several places. This identity must remain consistent.
- The application uses Firebase Authentication and Cloud Firestore.
- `presence.js` explicitly uses Realtime Database and a regional database URL.
- `communication.js` uses Firestore for conversations, call records, and WebRTC signaling. The media connection itself uses browser WebRTC APIs.
- `firebase.json` currently has Realtime Database and Hosting configuration, but no Firestore rules/indexes or Emulator Suite configuration.
- The repository has no root `package.json`, no committed `firestore.rules`, and no committed `firestore.indexes.json`.
- The current `.firebaserc` default alias points to the live GBD project. It must not be used as an implicit emulator/test target.

This is based on static source inspection. It is not proof that all runtime or dynamically loaded Firebase usage has been found.

## 3. Proposed architecture

### A. Separate environment entry points

Use distinct, explicit modules rather than a URL parameter, browser storage flag, or user-editable setting to choose an environment.

Proposed files:

- `firebase-bootstrap.js`: common app/service factory and fail-closed environment validation.
- `firebase-test-config.js`: test-only configuration with project ID exactly `demo-gbd-isolated`; no production project fallback.
- `firebase-production-config.js`: production configuration module, retained only for the later production migration/release plan. Do not import it from the test entry point.
- `firebase-emulator-config.js`: explicit emulator host/port settings for the isolated test harness.
- `firebase-test.html` (or a dedicated test-only app entry): loads the test bootstrap and test-only app routes.

The test branch's test entry point must import only the test configuration. If the emulator is unavailable or an expected emulator connection cannot be established, the test app should fail with a clear error rather than retrying against production.

Do not implement a runtime switch such as `?emulator=true`, a localStorage flag, or a hostname heuristic. Those are too easy to bypass or misconfigure.

### B. Preserve app identity

The bootstrap should expose two app instances:

1. Member app: Firebase default app identity.
2. Admin app: named app identity `GBD_ADMIN`.

Both instances must use the same selected environment's project configuration. The admin app must not silently initialize against a different project or reuse the wrong default app.

Service access should be centralised behind exported getters/factories for:

- Auth (member app and admin app as required).
- Firestore (member app and admin app as required).
- Realtime Database (member app for presence).

Do not eagerly initialize unused services on every page. Initialize each service once per app instance, after environment validation and emulator connection setup.

### C. Emulator connections

For the isolated test entry point, connect the exercised services to emulators before any Auth, Firestore, or Realtime Database operation:

- Authentication emulator.
- Firestore emulator.
- Realtime Database emulator.

The conventional Firebase Emulator Suite defaults are Auth 9099, Firestore 8080, and Realtime Database 9000, but actual ports and host must be confirmed in the dedicated emulator configuration before implementation. Do not hardcode assumptions into application pages.

The browser host used by a phone test may differ from the computer running the emulators. The emulator host must be reachable from the test device and must never be inferred from the production database URL.

If later source inspection confirms Storage, Functions, or Messaging SDK usage, those products need an explicit decision and emulator/test strategy before their operations are exercised. Do not assume that configuring Auth, Firestore, and RTDB automatically isolates every Firebase product.

## 4. Non-negotiable safety guards

1. Test mode accepts only project ID `demo-gbd-isolated`.
2. Test mode must throw before creating any Firebase service if the project ID is anything else.
3. Test mode must not import or fall back to production configuration.
4. Test mode must connect every enabled Firebase product to its emulator before the first service operation.
5. If an emulator connection fails, stop; do not continue online.
6. Do not use the live `.firebaserc` default alias for emulator setup or CLI operations.
7. Never run an unqualified Firebase CLI command. Any future CLI operation must explicitly target the demo project or a documented emulator-only command and be reviewed first.
8. Do not deploy, merge, or change the live Firebase Console resources as part of this work.
9. Keep GBD and QuizSpark completely separate.

## 5. Migration sequence

### Stage 1 — complete dependency mapping

- Confirm all Firebase SDK imports and service getters in the 27 identified files.
- Search the full source tree for Storage, Functions, Messaging, Analytics, App Check, Performance, and direct REST calls.
- Identify each file's app instance requirement (member default app or `GBD_ADMIN`).
- Identify scripts imported by pages that may initialize Firebase indirectly.
- Record every page/module and its current initialization pattern.

### Stage 2 — create isolated bootstrap only

- Add the test-only configuration and bootstrap modules.
- Add emulator settings and a minimal test entry page.
- Do not migrate the live app pages in the same change.
- Verify the test bootstrap rejects a production project ID and rejects missing emulator wiring.
- Verify the test bootstrap cannot import production config.

### Stage 3 — migrate a small test-only group

- Start with one non-admin test route and its dependencies.
- Then test the admin app identity separately.
- Then add RTDB presence.
- Migrate remaining pages in small batches only after each batch passes syntax and emulator tests.
- Avoid mass search-and-replace across all pages.

### Stage 4 — compatibility and regression testing

- Verify member Auth, admin Auth, Firestore reads/writes, and RTDB presence against synthetic emulator data.
- Confirm no test accounts, records, or requests appear in the live project.
- Run the existing authentication and route test plan.
- Test messaging and calls with isolated synthetic users and records.
- Record failures and fix them before any release discussion.

### Stage 5 — separate production release review

Only after the isolated build is stable, prepare a separate production migration plan. Do not copy test configuration into production. Production changes require the user's explicit approval and a reviewed backup/rollback plan.

## 6. Decisions still required before implementation

- Confirm the actual emulator host address reachable from the device used for testing.
- Confirm emulator ports and supported Node.js/Java versions on the machine that will run the suite.
- Complete the remaining product/dependency scan, especially for any indirect Storage or messaging services.
- Decide whether admin tests share the same demo project (recommended for coherent test data) while keeping the separate `GBD_ADMIN` app identity.
- Review Firestore schema/rules compatibility before writing emulator tests. The supplied rules were previously found not to match current app code and must not be installed as-is.

## 7. Current safety status

- This document is a design proposal only.
- No application code changed.
- No Firebase configuration, rules, indexes, accounts, or data changed.
- No Firebase CLI commands run.
- No emulator started and no tests run.
- No deployment, merge, or production change.
