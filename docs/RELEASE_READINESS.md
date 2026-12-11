# GBD Rebuild — Release Readiness

This branch is a review and testing branch. It is not deployed to Firebase Hosting.

## Verified in GitHub Actions

- Messenger contract and repository tests: passed.
- Static site checks: passed.
- 39 HTML pages scanned.
- 120 inline JavaScript blocks syntax-checked.
- 310 local links and asset references checked.

The static audit found and corrected incomplete shared-theme initializers across several pages, plus a syntax error in the administrator community page's notice helper.

## Work included

- Modular Messenger conversation/message repository and payload contract validation.
- Participant-scoped inbox and message subscriptions and supported message operations.
- Modular call repository, call-session state machine, WebRTC session controller, and tests.
- Authenticated client request for protected TURN configuration; no provider TURN API credential is embedded in the rebuilt Messages page.
- Automated static site checks and CI workflows.

## Release blockers — do not deploy until resolved

1. **Firestore Security Rules:** The repository contains Realtime Database rules only. `firebase.json` does not configure Firestore rules, and no Firestore rules file is tracked here. The live Firestore rules must be reviewed in Firebase Console and matched against the Messenger contracts before release. Do not replace them with guessed or permissive rules.
2. **Cloudflare Worker:** The Messages page requests `/turn-credentials` from the existing call-notification Worker. The Worker source is not in this repository, so the endpoint has not been verified or deployed. Until it is available and returns valid short-lived TURN credentials, calls may rely on public STUN and can fail on restrictive mobile networks.
3. **Credential rotation:** The previous live Messages page contained a browser-exposed TURN-provider credential. Removing it from the rebuilt page does not remove it from Git history or from the already deployed site. Rotate/revoke that credential with the provider before release.
4. **Administrator authorization:** Admin pages also contain a client-side administrator UID check. That is useful for hiding the admin interface, but it is not a security boundary. Firestore Rules must independently restrict moderation, account-control, and admin-activity writes to the authorized administrator identity.

5. **Live acceptance tests:** No test has been performed against two real Firebase accounts. Michael ↔ Dr. David text/media messaging, unread counts, persistence after sign-out, and calls must be tested with the actual Firebase project.
6. **Device tests:** Real Android Chrome and iPhone Safari microphone/camera, push notification, background, and network-change tests remain outstanding.

## Known scope limits to preserve

- The current Messenger contract supports text, image, and audio messages; replies, forwards, edits, delete-for-everyone, save, delivery/read markers, and participant-scoped preferences.
- Video/file attachments, reactions, and per-user delete-for-me are not in the currently documented Firestore contract. Do not enable these by writing unsupported fields or weakening security rules.
- Bulk message deletion and the inbox's manual mark-unread action still require a rules-compatible implementation.
- Web push can assist incoming-call routing, but a website cannot promise native-style incoming calls while fully closed on every Android/iOS browser.

## Revenue readiness

The current site is not yet configured to collect business revenue:
- The business listing page says verification requests are not yet open for paid requests and no verification payment is required or collected.
- Business subscription plans are marked as coming soon, with no subscription payment being collected.
- The Marketing page says paid advertising is not activated.

After core reliability and security are proven, a separate revenue phase should define and implement a real paid offer (for example, promoted business listings or subscription visibility), checkout, payment confirmation, refunds/cancellations, receipts, and admin controls. Do not display prices or accept manual transfers until the offer and payment process are approved and implemented.

## Release rule

Do not merge this branch to `main`, deploy Hosting, change live Firestore Rules, or deploy the Cloudflare Worker until the blockers above are reviewed and the owner explicitly approves the release.
