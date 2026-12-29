# Firebase Initialization Dependency Map — Review Branch

Branch: `review/firestore-rules-hardening-v2`

## Scope and safety

This is a source-level inventory only. It does not change Firebase configuration, browser code, data, rules, Hosting, Workers, or production services. The old Firebase project remains the production/default target; `gbd-rebuild` remains the separate review project.

## Confirmed initialization locations

| Area | Files | Observed pattern | Dependency / concern |
|---|---|---|---|
| Public entry | `index.html` | Initializes default app from embedded config | Also loads `auth-guard.js`; both can initialize or reuse the default app. |
| Shared signed-in guard | `auth-guard.js` | Initializes/reuses default app; creates Auth and Firestore | Imports `/presence.js`. |
| Presence | `presence.js` | Independently initializes/reuses default app | Exports presence watchers and online-status helpers; must share the intended app instance. |
| Navigation badges | `nav-badges.js` | Independently initializes/reuses default app | Loaded by several signed-in pages; must share the intended Auth/Firestore instance. |
| Home / Discover | `home.html` | Initializes/reuses default app | Also imports `presence.js`; loads auth guard and nav badges. |
| Account | `account.html` | Initializes default app from embedded config | Independent initialization path. |
| Business detail | `business.html` | Initializes/reuses default app | Also loads auth guard and nav badges. |
| Business management | `businesses.html` | Initializes/reuses default app | Also loads auth guard and nav badges. |
| Member profile | `member.html` | Initializes/reuses default app | Also imports presence and loads auth guard/nav badges. |
| Messaging | `messages.html` | Initializes/reuses default app | Also imports presence and loads auth guard/nav badges. |
| Settings | `settings.html` | Initializes/reuses default app | Imports presence helpers and loads auth guard/nav badges. |
| Other public/member pages | `community.html`, `contact.html`, `marketing.html`, `member-connections.html`, `members.html`, `notifications.html`, `public-member.html` | Each has its own initialization | Must be included in any environment-wide change, not just the main pages. |
| Admin shared guard | `admin/admin-guard.js` | Initializes/reuses named app `GBD_ADMIN` | Uses a separately named app instance; needs an explicit review config strategy. |
| Admin pages | `admin/index.html`, `admin/login.html`, `admin/members.html`, `admin/profile.html`, `admin/settings.html`, `admin/community.html`, `admin/review.html` | Independently initialize named `GBD_ADMIN` app | Their embedded configs must not be globally replaced. Admin UID checks are separate from Firebase project selection. |

## Key technical risks

1. Many modules call `getApp()` without specifying a name. This returns the default app, not necessarily the app for the environment the page is intended to use.
2. `getApps().length ? getApp() : initializeApp(config)` can silently reuse an already initialized app even if the embedded config belongs to a different Firebase project.
3. The shared guard, presence and badge modules each initialize Firebase separately. They need one consistent app-selection contract.
4. Admin pages use the named app `GBD_ADMIN`; changing only the default app would leave Admin connected separately.
5. The shared `auth-guard.js` and shared modules are loaded from root-relative URLs. A review page that imports those same files may still use the old project unless the environment is selected explicitly.
6. The project config does not by itself prove that Authentication, Firestore, Realtime Database, Storage, or App Check are correctly configured in `gbd-rebuild`.

## Safe integration design to implement next

- Introduce a single environment-aware Firebase bootstrap module with explicit, named app instances and exports for the app, Auth, Firestore, and any other required services.
- Select the environment through a deployment-specific setting or separate review entry point; do not infer it from a page URL or silently fall back to production.
- Make shared modules import the same bootstrap exports instead of independently calling `initializeApp` / `getApp`.
- Keep the production/default configuration unchanged. Review pages should explicitly select `gbd-rebuild`; production pages should explicitly retain the old project.
- Treat Admin as a separately named app, but source its configuration from the same explicit environment selection.
- Add a visible, unmistakable non-production indicator to review pages before connecting real user flows.
- Test project IDs at runtime and fail closed if a review page does not resolve to `gbd-rebuild`; never fall back to production.
- Validate Auth, Firestore, Realtime Database, Storage, and App Check separately. Do not assume that having a Web App config enables every service.

## Validation status

- Source-level inventory of key Firebase initialization sites completed.
- Shared-module import relationships checked for the primary user and Admin pages.
- No browser runtime tests performed.
- No Firebase CLI or Emulator tests performed.
- No Firebase service contacted.
- No Firebase data, rules, Hosting, Worker, or production configuration changed.
- No deployment performed.

## Next gate

Before changing shared initialization code, confirm the intended review deployment URL/hosting target and decide how review pages will select the review environment. Then implement and test the bootstrap only on the review branch.
