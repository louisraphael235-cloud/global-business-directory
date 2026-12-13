# GBD Firebase Initialization and Emulator Isolation Audit

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Scope: Static inspection of Firebase initialization in representative application entry points. No application code or Firebase resource changed.

## Confirmed finding

The Firebase configuration is duplicated inline across several application files. The following files were fetched and inspected on this branch:

| File | Firebase initialization observed |
|---|---|
| `account.html` | Firebase v11.10.0 imports; inline `firebaseConfig`; initializes Auth and Firestore |
| `index.html` | Firebase v11.10.0 imports; inline `firebaseConfig`; initializes Auth and Firestore |
| `home.html` | Firebase v11.10.0 imports; compact inline `config`; initializes Auth and Firestore |
| `auth-guard.js` | Firebase v11.10.0 imports; inline `firebaseConfig`; initializes Auth and Firestore |
| `settings.js` | Firebase v11.10.0 imports; compact inline `config`; initializes Auth and Firestore |
| `communication.js` | Firebase v11.10.0 imports; compact inline `config`; initializes Auth and Firestore |

The inspected configuration values identify the live project `global-business-director-7b2ee`.

## Why this blocks safe emulator testing

Changing only one page or only `.firebaserc` would not switch every Firebase client. A test session could initialize one page against the demo project while another script initializes Firebase against production. This creates a risk of mixing test and live authentication or data operations.

The existing files also use `getApps()/getApp()` in some places. A safe shared initializer must consistently reuse the same Firebase app instance and make emulator connection setup happen before any Auth or Firestore operation.

## Recommended design (not implemented)

1. Create one shared Firebase bootstrap module with explicit environment selection.
2. Keep the production Firebase configuration intact and separate.
3. In emulator mode, require an explicit test-only switch and use project ID `demo-gbd-isolated`.
4. Connect Auth and Firestore to their local emulator endpoints immediately after app/service initialization and before any reads, writes, listeners, or sign-in operations.
5. Add a hard safety assertion: emulator mode must reject the live project ID; test mode must not silently fall back to production.
6. Update every Firebase-using page/module to import the shared bootstrap rather than independently initializing Firebase.
7. Search the entire repository for remaining inline `initializeApp`, `getAuth`, `getFirestore`, project IDs, and direct Firebase SDK imports; verify every callsite is accounted for.
8. Test the shared bootstrap with emulator-only test fixtures before testing application flows.

## Important constraints

- Do not use a browser query parameter alone as the security boundary for selecting production versus emulator mode.
- Do not infer emulator mode from hostname or a loose substring check.
- Do not run mixed mode where Auth is emulated but Firestore or another data product remains live.
- Do not replace the live project ID globally.
- Do not add emulator connections to production startup.
- Do not run Firebase CLI commands with the repository's default project alias.
- No emulator, browser, unit, or end-to-end tests were run during this static audit.

## Current status

The duplication is confirmed in the six inspected files. This is representative evidence, not yet a claim that every Firebase callsite in the repository has been exhaustively inventoried. Before implementation, complete the repository-wide callsite inventory and decide how the test-only bootstrap is activated in a way that cannot be triggered accidentally on the live site.

No code changes, Firebase project changes, rules changes, data changes, or deployment occurred.
