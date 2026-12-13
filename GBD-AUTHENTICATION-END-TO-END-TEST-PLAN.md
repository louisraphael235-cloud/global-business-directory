# GBD Authentication End-to-End Test Plan

**Branch:** `gbd-global-social-rebuild-dec13`  
**Purpose:** Define repeatable tests before changing authentication code or Firebase rules.  
**Status:** Test plan only. No tests executed and no production resources changed.

## Current flows found in source

- Email registration: create Firebase Auth account, update display name, write user/public profile and reserve username, send verification email, sign out, then show a verification message.
- Email sign-in: sign in with email/password, require `emailVerified`, resend verification email if unverified and sign out; otherwise repair/save profile and navigate to the validated destination.
- Google sign-in: popup authentication, profile save, then navigate.
- Phone sign-in: SMS verification, profile save, then navigate. Phone accounts do not use the email-verification check.
- Forgot password: sends Firebase password-reset email.
- Return destination: same-origin URL only; account page, landing page, and root are rejected as destinations and fall back to `/home.html`.
- Existing session: `account.html?intent=signin` sends a currently signed-in user directly to Home.
- Member sign-out: shared guard function signs out and routes to `/account.html?loggedOut=1`.
- Admin sign-in is separate under `/admin/login.html`, and checks the configured administrator UID.

## Test environment prerequisite — blocking

Use a dedicated Firebase test project or an explicitly isolated Firebase Emulator Suite configuration. The repository's default `.firebaserc` alias points to the live GBD project. Do not run Firebase CLI commands against that default alias, and do not use real user accounts or production data for test runs.

Before any automated or manual auth tests:
1. Create/confirm a separate test Firebase project or emulator configuration.
2. Verify the project ID and Auth/Firestore emulator endpoints in the test setup.
3. Use synthetic test accounts and disposable test data.
4. Confirm the test app build cannot silently fall back to the production Firebase project.
5. Only then run tests.

## Test cases and expected outcomes

| ID | Scenario | Expected result |
|---|---|---|
| A01 | Logged-out visitor opens public `/` | Public landing page appears; no automatic entry into member Home. |
| A02 | Logged-out visitor opens `/home.html` directly | Protected content stays hidden; visitor is sent to sign-in with `returnTo=/home.html`. |
| A03 | Logged-out visitor opens another protected page | Redirect to sign-in preserves the original same-origin path, query, and hash. |
| A04 | Visitor registers with valid email, name, matching strong password | Auth account and profile/username writes succeed; verification email is sent; user is signed out and shown a clear verification message. |
| A05 | Registration uses duplicate email | No second account; clear error; form becomes usable again. |
| A06 | Registration uses weak or mismatched password | Validation blocks account creation; clear error. |
| A07 | Unverified email/password user signs in | Access denied; user signed out; verification email resent; clear message shown. |
| A08 | Verified email/password user signs in | Profile writes succeed; loading state appears; user enters requested safe destination or Home. |
| A09 | Wrong email/password | No protected content; useful error; retry is possible. |
| A10 | Google sign-in popup succeeds | Profile is created/repaired; user enters destination. |
| A11 | Google popup closed or blocked / domain unauthorized | No false success; useful error; retry possible. |
| A12 | Phone number is invalid or SMS cannot be sent | No sign-in success; useful error; controls recover. |
| A13 | Valid phone SMS code | Phone account is authenticated, profile writes succeed, then user enters destination. |
| A14 | Invalid/expired phone code | No app entry; useful error; retry or resend path works. |
| A15 | Forgot password with valid email | Reset request gives privacy-conscious confirmation and email arrives in test inbox. |
| A16 | Return URL is external or points to account/root/landing | Redirect is rejected; fallback is `/home.html`; no external redirect. |
| A17 | Existing signed-in member opens Sign In link | Deliberate, understandable continue-session behaviour; no confusing silent jump if UX is revised. |
| A18 | Member signs out from Home | Firebase session clears; user lands on sign-in with signed-out confirmation; protected pages remain inaccessible. |
| A19 | Member signs out from Settings or Profile | Same outcome as Home; no page-specific sign-out differences. |
| A20 | Member taps account switch | Current account signs out; user can choose a different account; no protected data flashes during transition. |
| A21 | Member waits past idle timeout | Session is locked/signed out; sign-in is required to continue. |
| A22 | Disabled/suspended/removed account opens a protected page | Session is ended and access denied. |
| A23 | Authenticated user refreshes a protected page | No flash of private content before auth check; valid session is retained. |
| A24 | Admin signs in with authorized UID | Admin control centre opens. |
| A25 | Non-admin signs in on admin page | Session is signed out and access denied; admin content remains hidden. |
| A26 | Admin signs out | Admin session clears and admin login page shows signed-out confirmation. |

## Known implementation blockers and observations

1. **Firestore profile schema mismatch:** current registration/login profile writes do not match the strict Firestore rules previously pasted by the owner. The login journey can authenticate successfully but fail at the profile-write step. Resolve canonical schemas and least-privilege rules together before interpreting A04/A08/A10/A13 as passing.
2. **Entry-page routing inconsistency:** `auth-guard.js` marks the entry page public, but its auth-state listener is only installed for non-public pages. A later entry-page redirect inside that listener is therefore unreachable. Decide the intended signed-in visitor behaviour and implement it in the correct public-page flow.
3. **Sign-out confirmation:** the shared guard sends `loggedOut=1`, but the account page's dedicated display of that marker was not confirmed in this inspection.
4. **Phone sign-in:** phone authentication is implemented in the account page. SMS quota, authorized domains, reCAPTCHA, and billing/provider setup must be checked in the isolated test environment before testing.
5. **Admin auth is separate:** test member and admin sessions independently; do not conflate their destinations or sign-out flows.
6. **Static-only review:** source inspection is not a successful test. Every case remains **Not run** until executed and recorded with environment, date, result, and evidence.

## Test result recording template

For each test, record:
- Test ID
- Test project ID (never a production project)
- Browser/device and app build/branch
- Synthetic account type (no password or secret values)
- Steps performed
- Expected result
- Actual result
- Pass / Fail / Blocked / Not run
- Error text and sanitized evidence
- Follow-up issue and retest result

## Exit criteria before any production proposal

- All critical member authentication tests pass in isolation.
- Firestore rules and every profile write path agree on a documented schema.
- Unauthenticated users cannot load protected pages or data.
- Sign-out, idle lock, account controls, and account switching are verified.
- Admin access is independently verified.
- No production deployment or rules change occurs until the owner reviews the results and explicitly approves the specific release.
