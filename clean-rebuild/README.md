# GBD Clean Rebuild

This is a new, isolated implementation. It does not replace the existing production site.

## Included in this first foundation
- Mobile-first purple, yellow and white GBD shell.
- Email/password registration, sign-in, Google sign-in and password reset through Firebase Authentication.
- Authenticated member area with Home, Discover, Directory, Alerts, Messages, Profile and Settings navigation.
- Firestore-backed text posts and pending business submissions.
- A separate clean Firestore ruleset at `clean-rebuild/firestore.rules`.
- Installable PWA manifest and minimal offline shell.

## Firebase target
The app imports the existing isolated configuration from `../firebase-config.js`, which targets the isolated Firebase project `gbd-rebuild`. Never point this rebuild at the production project during development.

## Important rollout gates
1. Deploy the new rules to the isolated Firebase project only.
2. Enable Email/Password and Google providers in Firebase Authentication.
3. Run emulator and real-device tests for registration, sign-in, password reset, profile creation, post creation and business submission.
4. Add messaging, notifications, calls, media uploads, business review tools and admin console only after their backend contracts and security tests are ready.
5. Keep paid plans, verification payments and promotion checkout disabled until payment integration is configured and tested.
6. Do not change production Hosting or production Firestore rules until the replacement passes review and the owner explicitly approves launch.

## Hosting
The files are kept under `clean-rebuild/` so the current root website and production deployment path are not changed. A later release configuration can publish this folder after testing.
