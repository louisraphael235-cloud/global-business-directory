# GBD Authentication and Route-Guard Audit

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Scope: read-only inspection of the current authentication and route-guard code. No application code, Firebase rules, configuration, or production resources were changed.

## Files inspected
- `auth-guard.js`
- `account.html`
- `index.html`
- `home.html`

## Confirmed behavior from source

1. **Private home route has two layers of protection.**
   - `home.html` loads `/auth-guard.js` and initially hides the page while authentication is pending.
   - `auth-guard.js` listens for ID-token changes on non-public pages. If there is no signed-in user, it redirects to `/account.html`.
   - It checks `accountControls/{uid}` and signs out accounts whose status is `disabled`, `suspended`, or `removed`.
   - The home page also has its own `onAuthStateChanged` listener and redirects to `account.html` if no user exists.

2. **Email/password sign-in requires email verification.**
   - Registration creates the Firebase Auth account, saves a Firestore profile, sends a verification email, and signs the user out.
   - Email/password sign-in checks `emailVerified`. If false, it sends another verification email and signs the user out.
   - A verified sign-in calls `saveUserProfile(...)` before `enterApp()`. If the profile write fails, the catch block displays an error and the redirect does not run.

3. **Google sign-in also saves the profile before entering the app.**
   - Google sign-in calls `saveUserProfile(...)` and then `enterApp()`.
   - A Firestore profile-write failure can therefore block entry after Firebase Authentication itself succeeded.

4. **The entry page is intentionally classified as public by the current guard.**
   - `/` and `/index.html` are in `isPublicPage`.
   - The protected-page `onIdTokenChanged` listener is only registered when `!isPublicPage`.
   - Therefore, the redirect-to-home branch inside that listener does not run on the public entry page. The source inspected does not establish that signed-in visitors to the root page are automatically sent to `home.html`.
   - This needs an explicit product decision: should the public directory/landing page remain viewable while logged out, or must every visitor authenticate before seeing it? The private community feed at `home.html` is separately guarded.

5. **The account page has a session shortcut.**
   - If a valid user is already signed in and opens `account.html?intent=signin`, the page redirects to `/home.html`.
   - This is expected for an existing authenticated session, but it can look like the sign-in form was skipped if the user expected to be asked for credentials every time.

## High-priority integration risk

The existing Firestore compatibility audit found that `account.html` writes profile fields such as `displayName` and `role`, while the user-supplied rules allow a different field set. Since sign-in and registration both save the profile before entering the app, a rules mismatch can prevent the redirect even when Firebase Authentication succeeds. Do not solve this by weakening rules or by bypassing profile validation.

## Required tests before changing the flow

Use a demo Firebase project and the Local Emulator Suite; do not point automated tests at the live GBD project.

- Logged-out visitor opens `home.html` → must be redirected to sign-in; private content must remain hidden.
- Logged-out visitor opens `messages.html` and `settings.html` → must be redirected; private content must remain hidden.
- Verified email/password account signs in → profile save succeeds, then enters home.
- Unverified email account signs in → stays on account page, receives verification instructions, and is signed out.
- Incorrect password → remains on account page with a clear error.
- Google sign-in → profile save succeeds before entering home.
- Disabled/suspended/removed account → is signed out and denied entry.
- Sign out, then press browser Back → private page must not become visible from cache.
- Already signed-in user opens `account.html?intent=signin` → verify whether the current automatic redirect matches the desired product behavior.
- Open `/` and `/index.html` while logged out and logged in → verify the agreed public/private landing-page policy.

## Test status and next safe action

This is a static source audit only. No browser, emulator, syntax, or end-to-end tests have been run. No behavior is marked as passed.

Before editing authentication code, settle the public-entry-page decision and align the profile write schema with the Firestore rules. Then add emulator tests for the route and account cases above. Production deployment remains out of scope.
