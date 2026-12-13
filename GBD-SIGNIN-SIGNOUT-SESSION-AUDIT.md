# GBD Sign-In, Sign-Out, and Session-Guard Audit

**Branch:** `gbd-global-social-rebuild-dec13`  
**Scope:** Read-only source inspection of the current testing branch.  
**Status:** No application code, Firebase configuration, Firebase data, or production resources changed. No deployment performed.

## Intended access flow confirmed in source

- `index.html` is the public landing/directory page and exposes Sign In and Register links.
- `account.html` is the sign-in/register page.
- `home.html` is the member feed and has its own Firebase auth-state listener.
- `auth-guard.js` protects non-public pages and redirects unauthenticated visitors to `account.html`, preserving the requested route in `returnTo`.
- After successful email/password, Google, or phone authentication, `account.html` saves the user profile before calling `enterApp()`.
- `enterApp()` redirects to the validated same-origin return destination, defaulting to `/home.html`.

## Existing-session behaviour

- `account.html` waits for `auth.authStateReady()`.
- If a valid current user exists and the URL has `intent=signin`, it redirects directly to `/home.html`.
- This explains why an already-authenticated user can open the Sign In link and not see the credential form. It is an existing-session shortcut, not evidence that a logged-out visitor can bypass authentication.
- If the user is already signed in without `intent=signin`, the page displays a message instead of silently redirecting.
- Do not remove Firebase persistence or force repeated passwords without an explicit product decision; account switching and remembered sessions are intended behaviours.

## Sign-out and session locking

- `auth-guard.js` defines `window.gbdSecureSignOut`: it hides the protected page, calls Firebase `signOut`, clears session storage, and redirects to `/account.html?loggedOut=1`.
- `home.html`, `member.html`, and `settings.js` use this shared sign-out function when available, with fallback sign-out logic.
- The guard also has an idle-session lock path and checks `accountControls/{uid}` for disabled, suspended, or removed accounts before enabling protected pages.
- Sign-out controls are wired in the inspected Home, Member, and Settings code. The messaging page's logout wiring was not confirmed in this pass.

## Findings requiring attention before implementation

1. **Entry-page redirect branch appears unreachable in the shared guard.** The code defines the entry page as public, but installs the `onIdTokenChanged` listener only when the page is not public. Inside that listener is a later `if (isEntryPage)` redirect to Home. That branch cannot run under the current condition. This is not by itself an authentication bypass; it is a routing logic inconsistency to resolve deliberately.
2. **The account-page existing-session redirect is intentional but can surprise the user.** Keep it as a session convenience unless the product owner chooses a visible “Continue as…” confirmation instead.
3. **Profile-write dependency remains a login risk.** Email/password and Google sign-in save or repair Firestore profile records before entering the app. If Firestore rules reject those writes, authentication may succeed while the UI remains on the account page. The previously documented schema/rules mismatch must be resolved before treating the sign-in journey as reliable.
4. **The `loggedOut=1` query marker is sent after sign-out, but this pass did not confirm a dedicated message handler for that parameter.** Consider a clear “You have signed out” message as a small UX improvement, not a security requirement.
5. **No runtime proof.** No browser, Firebase Auth emulator, Firestore emulator, device, or end-to-end test was run. This report is based on static source inspection only.

## Recommended safe test cases

Use a dedicated Firebase test project or isolated emulator before exercising real auth or rules. Do not use the repository's default Firebase project alias for tests because it points to the live GBD project.

- Logged-out visitor opens `/` and can see the public landing page.
- Logged-out visitor opens `/home.html` and is redirected to sign-in.
- After successful sign-in, the user returns to the requested protected route or Home.
- Profile-save failure shows a useful error and does not falsely claim successful entry.
- Existing signed-in user opens `account.html?intent=signin` and receives the intended continue-session behaviour.
- User signs out; Firebase session is cleared; protected pages cannot be reopened without authentication.
- Disabled/suspended/removed account is signed out and cannot access member pages.
- Idle lock signs out and requires reauthentication.
- Account switch path allows selecting another account without exposing protected content during transition.

## Safety boundary

This is an audit only. Do not merge this branch, change production Firestore rules, run an unqualified Firebase CLI command, or deploy without separate review and explicit approval.
