# GBD Page-by-Page Authentication Route Matrix

**Branch:** `gbd-global-social-rebuild-dec13`  
**Scope:** Read-only inventory of HTML routes in the repository root and `/admin/`, compared with the shared member guard and administrator guard.  
**Status:** Route inventory and policy recommendations only. No code or Firebase resources changed.

## 1. Access classes

- **Public:** accessible without signing in. Page content may offer sign-in for actions that require an account.
- **Member:** requires an authenticated, active GBD member account.
- **Administrator:** requires the designated administrator account, independently enforced by Firestore rules.
- **Redirect / utility:** forwards to another route or provides an offline fallback; its destination or intended use determines access.

This is a proposed access matrix based on current page behavior and existing guard configuration. It is not an instruction to change routes before the product decisions in section 5 are confirmed.

## 2. Public pages

| Route | Current source behavior | Proposed access | Notes |
|---|---|---|---|
| `/` and `/index.html` | Classified public by `auth-guard.js`; landing page has sign-in/register entry points and public directory/review content | Public | Decide whether signed-in visitors should stay on the landing page or go to the mixed feed. |
| `/about.html` | Classified public; shared guard loaded | Public | No sign-in requirement found in route classification. |
| `/contact.html` | Classified public; shared guard loaded | Public | Contact page contains its own page logic; keep guest access. |
| `/privacy.html` | Classified public; shared guard loaded | Public | Legal information. |
| `/terms.html` | Classified public; shared guard loaded | Public | Legal information. |
| `/help.html` | Classified public; shared guard loaded | Public | Help information. |
| `/cookies.html` | Classified public; shared guard loaded | Public | Cookie information. |
| `/safety.html` | Classified public; shared guard loaded | Public | Safety information. |
| `/business-guide.html` | Classified public; shared guard loaded | Public | Business guide. |

## 3. Public-facing routes with a current guard conflict

| Route | Evidence in page source | Current guard behavior | Proposed access |
|---|---|---|---|
| `/business.html` | Signed-out branches display sign-in prompts for follow, message and review actions while the business page loads | Not in shared public-page allowlist, so signed-out visitor is redirected | Public business detail; require sign-in only for member actions |
| `/community.html` | Explicit signed-out branch hides composer but still loads public community posts | Not in shared public-page allowlist, so signed-out visitor is redirected | Public read-only feed; sign-in required to publish, react or report |
| `/public-member.html` | Explicit signed-out branch displays limited public-profile information and prompts sign-in for member-only details | Not in shared public-page allowlist, so signed-out visitor is redirected | Public limited profile; sign-in required for member-only information/actions |

These are confirmed source-level conflicts between page behavior and shared route classification. The recommended access is based on those explicit guest branches; test before changing the allowlist.

## 4. Member-only routes

| Route | Guard / source observation | Proposed access |
|---|---|---|
| `/home.html` | Shared `auth-guard.js`; page also checks authenticated user | Member |
| `/messages.html` | Shared `auth-guard.js`; messaging and calls | Member |
| `/settings.html` | Shared `auth-guard.js` | Member |
| `/businesses.html` | Shared guard; page requires sign-in to submit/manage listings | Member |
| `/member.html` | Shared guard; profile editor and account-specific data | Member |
| `/member-connections.html` | Shared guard; member connection/follower data | Member |
| `/members.html` | Shared guard; member directory listing | Member pending product decision on whether member discovery should be public |
| `/notifications.html` | Shared guard; account notifications | Member |
| `/marketing.html` | Shared guard; account/business marketing workspace | Member |
| `/messaging-demo.html` | Shared guard is loaded; confirm whether this is a private test page or a public demonstration before release | Member for now; review purpose |

## 5. Authentication and utility routes

| Route | Current behavior | Proposed access |
|---|---|---|
| `/account.html` | Authentication entry page; contains email/password and Google sign-in flows | Public |
| `/offline.html` | No shared guard; offline fallback page | Public utility |
| `/admin.html` | Redirect stub to `/admin/` | Redirect; destination is Administrator |
| `/admin-activity.html` | Legacy redirect stub to `/admin/activity.html` | Redirect; destination is Administrator |
| `/admin-community.html` | Legacy redirect stub to `/admin/community.html` | Redirect; destination is Administrator |
| `/admin-members.html` | Legacy redirect stub to `/admin/members.html` | Redirect; destination is Administrator |
| `/admin-profile.html` | Legacy redirect stub to `/admin/profile.html` | Redirect; destination is Administrator |
| `/admin-settings.html` | Legacy redirect stub to `/admin/settings.html` | Redirect; destination is Administrator |
| `/admin-app.html` | Legacy admin-related route; inspect its redirect destination before changing or removing | Redirect / review |

## 6. Administrator-only routes

The pages below use the separate `/admin/admin-guard.js` (except the login page, which must remain reachable for authentication). The administrator UI checks a designated UID in client code. Firestore rules must independently enforce administrator privileges.

| Route | Current source behavior | Proposed access |
|---|---|---|
| `/admin/login.html` | Email/password and Google admin sign-in; checks designated UID | Public sign-in entry, but grants no admin data access until UID authorization succeeds |
| `/admin/` (index) | Admin control centre | Administrator |
| `/admin/activity.html` | Admin activity history | Administrator |
| `/admin/community.html` | Community moderation | Administrator |
| `/admin/members.html` | Account management | Administrator |
| `/admin/profile.html` | Admin profile | Administrator |
| `/admin/review.html` | Business, verification, reviews and support review | Administrator |
| `/admin/settings.html` | Categories and website settings | Administrator |

## 7. Guard coverage observations

1. The shared `auth-guard.js` is loaded on the public landing page and public information pages. It intentionally exempts routes in its public-page set.
2. `business.html`, `community.html`, and `public-member.html` load the shared guard but are absent from that public-page set despite guest-view branches.
3. Member pages such as `home.html`, `messages.html`, `settings.html`, `businesses.html`, `member.html`, `member-connections.html`, `members.html`, `notifications.html`, and `marketing.html` load the shared guard.
4. The separate admin guard protects the admin workspaces and redirects unauthenticated visitors to the admin login page. The login page is intentionally not guarded by that script.
5. Legacy root-level admin URLs are redirect stubs; access protection must be confirmed at the destination.
6. `offline.html` has no authentication guard, which is appropriate for an offline fallback.
7. A route guard is not a substitute for Firestore security rules. Every private/admin data operation must be denied by Firestore rules to unauthorized users even if a page is hidden or a URL is guessed.

## 8. Decisions needed before implementation

1. Confirm public guest access for business detail pages, public community posts, and limited public member profiles. Their existing page logic indicates that this was intended.
2. Confirm whether `members.html` (member discovery) should be public or member-only.
3. Confirm whether signed-in visitors opening `/` or `/index.html` should be redirected to the mixed Home feed.
4. Confirm the intended audience for `messaging-demo.html` and whether `admin-app.html` is still used.

No route policy was changed because these are product decisions, not safe assumptions.

## 9. Recommended next steps

1. Finalize the four decisions above.
2. Create one central route policy table and align the shared guard with it.
3. Remove or consolidate redundant page-level redirects only after guard behavior is tested.
4. Test direct URL entry, refresh, back/forward navigation, expired sessions, disabled accounts, and unauthorized admin accounts in an isolated test environment.
5. Test Firestore rules independently for every collection and role.
6. Review results and obtain explicit approval before production deployment.

## 10. Test and safety status

- Repository HTML inventory inspected in the testing branch, including the `/admin/` directory.
- Source-level guard references and selected guest/authentication branches inspected.
- No browser runtime, syntax, Firebase Emulator, or end-to-end tests were run.
- No Firebase CLI commands were run.
- No Firebase Auth users, Firestore data, rules, indexes, hosting configuration, or production resources were changed.
- No application code was modified and no deployment was performed.
