# GBD Repository-Wide Firebase Initialization Inventory

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Scope: Static repository scan of tracked HTML, JavaScript, module, TypeScript, and JSON files in the branch tree. No source code changed.

## Scan method and limits

- Retrieved the recursive Git tree for this branch.
- Identified 53 candidate `.html`, `.js`, `.mjs`, `.ts`, and `.json` files.
- Fetched the candidate files and inspected them for Firebase SDK imports, `initializeApp`, `getApp`, `getApps`, `getAuth`, `getFirestore`, `getDatabase`, Firebase configuration objects, and the GBD project ID.
- This is a static pattern inventory. It does not prove that every runtime-loaded script or dynamically constructed import has been found; it also does not replace a full dependency/runtime trace.

## Files with Firebase initialization or service access

### Public/member application and shared modules (18)

- `account.html`
- `index.html`
- `home.html`
- `auth-guard.js`
- `settings.js`
- `communication.js`
- `business.html`
- `businesses.html`
- `community.html`
- `contact.html`
- `marketing.html`
- `member-connections.html`
- `member.html`
- `members.html`
- `nav-badges.js`
- `notifications.html`
- `presence.js`
- `public-member.html`

### Admin application (9)

- `admin/activity.html`
- `admin/admin-guard.js`
- `admin/community.html`
- `admin/index.html`
- `admin/login.html`
- `admin/members.html`
- `admin/profile.html`
- `admin/review.html`
- `admin/settings.html`

**Total confirmed files in this scan: 27.**

The admin pages use a separately named Firebase app instance, `GBD_ADMIN`, in several places. A future shared bootstrap must preserve intentional app-name separation while still enforcing the same environment/project safety rules.

## Key implications

1. Emulator isolation is a repository-wide change, not a six-file edit.
2. The normal app and admin app both need explicit, consistent test-mode configuration.
3. Realtime Database is also used by `presence.js`; configuring only Auth and Firestore emulators is not enough for tests that exercise presence.
4. Before any runtime test, determine whether other Firebase products (such as Storage, Functions, or Messaging) are initialized or called indirectly, and either emulate them or make their use unavailable in the test harness.
5. The test harness must use `demo-gbd-isolated`, explicitly connect every exercised Firebase product to its emulator, and fail closed if the project ID or emulator wiring is wrong.
6. Keep production configuration intact and do not change the live Firebase project.

## Recommended next step

Design a single environment-aware bootstrap that exposes the default member app and the separately named admin app, with emulator connections established before any service operation. Then migrate callsites in small reviewable groups, starting with a dedicated test-only harness. Do not begin broad automated replacements until module dependencies and app-instance expectations have been mapped.

## Safety status

- No application files changed.
- No Firebase configuration or rules changed.
- No Firebase CLI commands run.
- No emulator started and no tests run.
- No live project data read or written.
- No deployment or merge to `main`.
