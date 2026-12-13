# GBD Authentication Route-Coverage Audit

**Branch:** `gbd-global-social-rebuild-dec13`  
**Scope:** Read-only source inspection of route classification, member-page guards, and administrator-page guards.  
**Status:** Findings only. No application code, Firebase configuration, rules, data, hosting, or production resources were changed. No browser or emulator tests were run.

## 1. Summary

The shared member guard is present on several important pages, and the separate administrator guard checks a hard-coded administrator UID. However, the route classification in `auth-guard.js` does not match the guest-access behavior implemented by some page scripts. There is also an unreachable signed-in landing-page redirect inside the guard.

These are source-level findings, not proof of how every deployed browser session behaves.

## 2. Findings

### Finding A — Guest-access pages are classified as private

The shared guard's public-page set includes the entry page and these information pages: `about.html`, `contact.html`, `privacy.html`, `terms.html`, `help.html`, `cookies.html`, `safety.html`, and `business-guide.html`.

The following pages also load `/auth-guard.js`, but are not in that public-page set:

- `business.html`
- `community.html`
- `public-member.html`

Their own page scripts contain guest-facing behavior:
- `business.html` has sign-in prompts for following, messaging, and reviewing while still loading a business profile.
- `community.html` explicitly handles a signed-out visitor by hiding the composer and loading public community posts.
- `public-member.html` contains a signed-out visitor branch that displays limited public-profile information and asks the visitor to sign in for member-only details.

Because the shared guard redirects every non-public route when no authenticated user exists, those guest branches may be unreachable for signed-out visitors. This is a route-policy conflict that needs a product decision and a controlled test before changing the public-page list.

### Finding B — Signed-in landing-page redirect is unreachable

`auth-guard.js` defines `/` and `/index.html` as entry pages. It also defines them as public pages. The authentication listener that contains the redirect to `/home.html` is installed only when `!isPublicPage`.

Therefore, the `if (isEntryPage)` redirect inside that listener cannot run on the entry page under the current conditions. A signed-in user can remain on the public landing page unless another page-level script redirects them.

This should be resolved only after confirming the desired experience: logged-out visitors may view the public landing page, while authenticated visitors should either remain there or be sent to the mixed feed. The current agreed product direction is not to silently force a change without that decision.

### Finding C — Administrator area uses a separate UID gate

The admin pages use `/admin/admin-guard.js` and a separate Firebase app named `GBD_ADMIN`. The guard hides the page while checking authentication, redirects signed-out visitors to `/admin/login.html`, and signs out users whose UID does not match the configured administrator UID.

The administrator login page also checks the same UID after email/password or Google sign-in. Several admin pages repeat their own UID checks.

This is a useful separate front-end gate, but front-end checks alone do not secure Firestore data. Admin Firestore rules must independently enforce the authorized UID and validate each operation. The admin guard's behavior was inspected in source only; it was not runtime-tested.

### Finding D — Existing route coverage is not uniform

Observed examples:
- `home.html`, `messages.html`, and `settings.html` load the shared member guard.
- `businesses.html`, `member.html`, `member-connections.html`, `notifications.html`, and `marketing.html` also load it.
- The admin pages use the separate admin guard.
- `index.html` loads the shared guard but is intentionally classified as public.
- `offline.html` and legacy redirect pages require separate review if they are intended to be directly accessible.

This audit did not establish that every route in the repository has been exhaustively classified.

## 3. Recommended safe sequence

1. Confirm route policy for signed-out visitors: business profiles, public community posts, and public member profiles.
2. Confirm whether a signed-in visitor opening `/` or `/index.html` should be redirected to `/home.html`.
3. Create a route inventory with one explicit access class per page: public, signed-in member, or administrator.
4. Align the shared guard and page-level guest branches to that inventory.
5. Test signed-out, signed-in, disabled-account, and unauthorized-admin cases in an isolated Firebase test environment.
6. Review Firestore rules separately; never rely on client-side route guards as database security.
7. Only after tests and explicit approval consider any production release.

## 4. Test status and safety

- Source inspection only.
- No browser tests, Firebase Emulator tests, syntax tests, or end-to-end tests were run.
- No Firebase CLI commands were run.
- No Firestore rules, Realtime Database rules, indexes, authentication users, database documents, hosting files, or live website resources were changed.
- No deployment was performed.

## 5. Conclusion

The next safe implementation step is **not** to change authentication code immediately. First finalize the route access table, especially for guest-visible business, community, and member pages, and decide the signed-in landing-page behavior. Then implement and test the route policy on the isolated testing setup.
