# GBD Whole-Site Release Readiness

Status date: 2026-12-25
Working branch: `review/education-autocomplete-only`
Production branch: `main` (protected; do not merge or deploy without owner approval)

## Release objective

Deliver one integrated, usable GBD website. A feature is not complete merely because its source code exists or a unit test passes. Critical user journeys must work in a deployed preview, persist correctly, and pass authorization checks.

## Current verified checkpoints

- [x] Education Worker unit tests pass on commit `c73196c631ddb71da920d204d7e9fcf1bca7eb05`.
- [x] Static-site validation passes on that commit.
- [x] Firestore candidate rules compile and focused emulator tests pass on that commit.
- [x] The education autocomplete code is wired to the member profile's primary, secondary, and university/college fields.
- [x] Singapore MOE pilot builder validates 337 reviewed source records; this is a country pilot, not global coverage.
- [ ] The education review database schema audit has not been run; city/postal search assumptions must not be made until it is.
- [x] Expanded logged-out browser checks cover protected-page redirects for business, member profile, messages, settings, notifications, home, community, and member discovery pages; desktop/mobile browser job passed on commit `9fc4c94a48325eb8ee619e693b887f3706adfb87`.
- [ ] Authenticated profile editing, privacy enforcement, and save-refresh tests remain outstanding.
- [ ] The deployed Firestore rules and indexes have not been verified against the candidate rules and current app writes.
- [ ] No complete end-to-end release test has been performed.

## Current verified checkpoints

- [x] On commit `2f7d3010c5660c7326eb630158ed48d8ed453f6d`, GitHub Actions passed static-site validation, education Worker/dataset tests, browser smoke tests (desktop and mobile), Firestore candidate emulator tests, and candidate-rules compilation.
- [x] Browser smoke tests verified the public directory and account page load, the logged-out business portal redirects to account entry, no uncaught page errors occur in those checks, and the public directory has no major horizontal overflow at a 390px viewport.
- [x] Expanded logged-out access checks for profile, messages, settings, notifications, home, community, and member discovery pages pass on commit `9fc4c94a48325eb8ee619e693b887f3706adfb87`.
- [x] Latest GBD Site Checks run `51759523747` passed all four jobs: static-site validation, education Worker/dataset tests, desktop/mobile browser smoke tests, and Firestore candidate emulator tests.
- [x] Latest separate Firestore Candidate Check run `51759523678` passed candidate-rule compilation and focused emulator access tests.
- [ ] These browser tests use a local static server in CI. They do not verify authenticated Firebase journeys, live database persistence, or the deployed preview.

## Whole-site release gates

### 1. Account and identity
- [ ] Sign up, sign in, sign out, password reset, Google/mobile sign-in as configured.
- [ ] Logged-out users cannot enter protected pages through stale sessions.
- [ ] Existing accounts and legacy profiles remain compatible.
- [ ] Profile changes persist after refresh and re-login.

### 2. Personal profiles
- [ ] Cover and profile photo display and upload correctly on mobile and desktop.
- [ ] Bio and personal information save, reload, and synchronize to public profile.
- [ ] Field-level Public/Friends/Only me privacy is enforced by rules and UI.
- [ ] Primary school, secondary school, and university suggestions work; manual entry remains possible.
- [ ] Posts/followers/following and profile navigation show correct data.

### 3. Business directory
- [ ] Business creation, editing, ownership, pending/approved/verified states.
- [ ] Directory search, category/location filters, business detail pages.
- [ ] Reviews, follows, contact actions, and owner/customer permissions.
- [ ] Admin approval actions are authorized server-side.

### 4. Feed and community
- [ ] Create text, photo, and video posts; validate media limits and upload failures.
- [ ] Feed loads, paginates, and refreshes correctly.
- [ ] Like, comment, share, report, and moderation flows persist and enforce permissions.

### 5. Messaging, calls, and notifications
- [ ] Two separate accounts can start and continue member-to-member conversations.
- [ ] Customer-to-business conversations use the intended participant model.
- [ ] Text/media messages and conversation preview/unread metadata remain consistent.
- [ ] Read/delivered receipts, typing, archive, mute, pin, edit/delete/forward, and call records are permission-tested.
- [ ] Voice/video call lifecycle and notifications work across two devices or browser sessions.
- [ ] Inbox and notifications recover cleanly after refresh, sign-out, and sign-in.

### 6. Admin, settings, and platform
- [ ] Admin-only pages/actions are protected by Firestore rules, not merely hidden in UI.
- [ ] Account controls, support reports, audit activity, and business review flows work.
- [ ] Settings, themes, privacy controls, and account preferences persist.
- [ ] PWA/service worker update and offline behaviour do not serve stale protected pages.
- [ ] Mobile layout and accessibility checks cover key journeys.

## Required verification layers

1. Static checks: HTML scripts, local references, configuration.
2. Unit tests: validation and isolated business logic.
3. Firestore emulator tests: allowed and denied operations for each collection and role.
4. Integration tests: connected page/service/database behaviour.
5. Browser tests on the deployed preview: real taps, forms, uploads, navigation, refresh, and error states.
6. Mobile checks: narrow-screen layout and supported device/browser behaviour.
7. Release checks: no critical/high severity failures, production data preserved, rollback path documented.

## External access / evidence still required

- Firebase Console access or owner-provided export of the currently deployed Firestore rules and indexes is needed to compare production security with the candidate rules. The repository candidate is not proof of deployed security.
- The read-only D1 audit must be executed against `gbd-education-directory-review`; do not alter the database during audit.
- A test account pair and access to the deployed preview are needed for authenticated two-account browser journeys. Do not use real user data in test fixtures.

## Release policy

- Keep work on review branches and preview deployments.
- Do not reset, migrate, or bulk-import production data during feature work.
- Do not merge to `main`, deploy production Firebase rules, or publish a production Worker without explicit owner approval.
- Mark each gate complete only with reproducible evidence (test output, browser result, or verified console state).
- Release only after critical journeys pass and the owner approves.

## Profile persistence and privacy checkpoint — 2026-12-25

- [x] Latest workflow on commit `03866bf0bb6172a7f99d371fdc988322105686c7` ran `tests/firestore-profile-details.test.mjs` against the Firestore Emulator: 8 tests passed, 0 failed.
- [x] Emulator tests verify that profile details and Bio can be written and read back, Friends visibility values are accepted, private registration details are not readable by another member, and private residential addresses / date of birth are rejected from public and friends projections.
- [x] The member profile's public projection omits residential address and date of birth; its friends projection also explicitly deletes residential address.
- [ ] These are emulator/rules and source-code checks, not a signed-in browser session against the deployed preview. They do not prove the UI save buttons, Firebase Authentication session, or live Firestore project work together.
- [ ] Next required evidence: use a disposable authenticated preview account to edit Bio and one personal detail, save, reload, sign back in, and confirm persistence; verify a second account cannot read private fields.

