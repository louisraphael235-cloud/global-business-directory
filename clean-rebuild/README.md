# GBD Clean Rebuild

This is a new, isolated implementation. It does not replace the existing production site.

## Brand direction
- Approved Royal Navy: `#142B50`
- Approved Gold: `#E5B83E`
- White: `#FFFFFF`
- Light Silver: `#DDE5EF`
- Tagline: **Find What Matters. Connect Without Borders.**
- The current shell uses a text GBD mark with a restrained pulse. The exact supplied logo file has not yet been integrated; do not treat the text mark as the approved final logo.

## Current foundation
- Mobile-first member shell with email/password and Google sign-in, plus password reset.
- Authenticated Home, Discover, Directory, Alerts, Messages and Profile areas.
- Firestore-backed text posts, business submissions, reviews, reports, notifications and member conversations.
- Separate administrator page with claim-based access checks, business review, reports and member account controls.
- Installable PWA manifest and minimal offline shell.
- Firestore security rules with automated emulator tests; latest recorded run passed all 30 rules tests and static checks.

## Known rollout blockers
- The isolated media Worker is not deployed and `MEDIA_WORKER_URL` is empty, so photo and voice uploads remain disabled.
- Real WebRTC voice/video calls, synchronized call controls, push delivery when the app is closed, and true online presence are not implemented.
- The supplied original logo asset is not yet in the repository; the current GBD text mark is temporary.
- Full member experience and admin workflows still require end-to-end device testing.

## Firebase target
The app imports the isolated configuration from `../firebase-config.js`, which targets the isolated Firebase project `gbd-rebuild`. Never point this rebuild at the production project during development.

## Rollout gates
1. Integrate the exact approved logo asset and review the mobile appearance.
2. Deploy rules and configure authentication providers in the isolated Firebase project only.
3. Configure and test the isolated media Worker and Cloudinary signed presets.
4. Implement missing calls, push, presence and remaining product features.
5. Run the complete end-to-end test on a real phone, including security and offline cases.
6. Keep payments disabled until the payment integration is configured and tested.
7. Do not change production Hosting or production Firestore rules until the replacement passes review and the owner explicitly approves launch.

## Hosting
The files are kept under `clean-rebuild/` so the current root website and production deployment path are not changed.
