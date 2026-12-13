# GBD Isolated Firebase Migration — Stage 1

Date: 2026-12-13

## Scope
- Work branch: `gbd-isolated-firebase-dec13`
- Base branch: `gbd-global-social-rebuild-dec13`
- Isolated Firebase project: `gbd-rebuild`
- Production project: `global-business-director-7b2ee`

## Changes made on this branch only
1. Added `firebase-config.js` as the shared Firebase bootstrap for the isolated project.
2. Added `getGbdApp()` for the default app and `getGbdAdminApp()` for the separate `GBD_ADMIN` named app.
3. Updated `.firebaserc` so the CLI default is `gbd-rebuild`; production is retained only as the explicit `production` alias.
4. Migrated the following app modules/pages to the shared bootstrap:
   - `index.html`, `home.html`, `account.html`, `auth-guard.js`, `presence.js`, `members.html`, `member.html`
   - `business.html`, `businesses.html`, `community.html`, `notifications.html`, `public-member.html`, `member-connections.html`
   - `settings.js`, `communication.js`, `contact.html`, `marketing.html`, `nav-badges.js`
   - `admin/admin-guard.js`, `admin/index.html`, `admin/login.html`, `admin/activity.html`, `admin/community.html`, `admin/members.html`, `admin/review.html`, `admin/profile.html`, `admin/settings.html`

## Not done
- No Firebase deployment or Cloudflare deployment was run.
- No Firestore data, Authentication users, Realtime Database data, or Storage data was changed.
- No Firestore rules or indexes were deployed or replaced.
- No production branch or production Firebase project was changed.

## Blocking checks before authentication or feature testing
1. Re-scan every runtime entry point for production Firebase configuration and test the shared bootstrap on the preview build.
2. Reconcile actual stored document fields with the current application writes/queries. Initial samples show meaningful schema drift:
   - Stored post sample uses `authorUid`; current feed code reads/writes `authorId`.
   - Stored public profile sample uses `uid`, `fullName`, `photoURL`, `coverPhotoURL`; current member-profile synchronization also uses names such as `userId`, `displayName`, and `profilePhoto`.
   - Stored user profile and post images are Base64 data URLs; image-size and document-size handling needs review.
   - Stored message sample has only `senderId`, `text`, and `createdAt`; current messaging code uses additional message fields and actions.
3. Build Firestore rules from the verified read/write paths and document schemas, then run Emulator/rules tests. Do not deploy the pasted rules as-is.
4. Review the hard-coded admin UID and establish a secure isolated-project admin authorization method before testing the admin console.

## Safety
The work branch is isolated from the live branch. The `.firebaserc` default now points to `gbd-rebuild`, but deployment remains intentionally untested and must not be run until the Firestore rules, indexes, and app migration checks are complete.
