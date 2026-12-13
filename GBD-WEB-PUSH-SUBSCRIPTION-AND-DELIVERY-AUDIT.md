# GBD Web Push Subscription and Delivery Path Audit

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Status: Read-only source trace. No code or external worker changed.

## 1. Components identified

The repository contains the browser-side Web Push implementation in:

- `settings.js`
- `communication.js`
- `service-worker.js`

Both page modules call the external Cloudflare Worker:

`https://gbd-call-notifications.louisraphael235.workers.dev`

The Worker source/configuration is not present in the inspected repository tree. Its backend behavior, authentication checks, storage bindings, VAPID private-key handling, and delivery implementation therefore cannot be verified from this repository.

## 2. Subscription registration path

The Settings flow in `settings.js` (lines 16–34):

1. Requires a signed-in Firebase user.
2. Checks browser Notification, Service Worker, and PushManager support.
3. Requests notification permission when the user taps Enable.
4. Registers `/service-worker.js` and waits for it to become ready.
5. Requests the VAPID public key from Worker `GET /public-key`.
6. Reuses the browser's existing push subscription or creates one with `pushManager.subscribe()`.
7. Gets a refreshed Firebase ID token.
8. Sends `POST /subscribe` with the ID token and serialized push subscription.
9. Expects a successful JSON response before showing the enabled status.

The call flow in `communication.js` (lines 18–54) independently implements a very similar registration process for call notifications.

## 3. Delivery endpoints found

`communication.js` calls:

- `POST /notify` — sends an incoming call notification request. The payload includes the Firebase ID token, target UID, call type, call ID, caller name, and optional HTTPS caller photo.
- `POST /notify-message` — sends a message notification request. The payload includes the Firebase ID token, conversation ID, and message ID.

The client expects JSON responses and checks HTTP status plus a `success` flag.

The client-side source does not establish whether the Worker verifies that the authenticated caller may notify the specified recipient or access the supplied conversation/message. Those authorization checks must be reviewed in the Worker source.

## 4. Service worker behavior

`service-worker.js`:

- Handles the browser `push` event.
- Parses a JSON payload, with a text fallback.
- Displays a notification using `showNotification()`.
- Uses notification type/call ID to select a notification tag.
- Restricts notification click navigation to the same origin.
- Opens or focuses the requested in-site page when the user taps the notification.

This is browser Web Push, not Firebase Cloud Messaging. No Firebase SDK is imported by this service worker.

## 5. Important findings and risks

### A. Two independent registration implementations

Settings and Communication each implement VAPID key retrieval, subscription creation, ID-token retrieval, and Worker registration. This creates a risk of duplicated logic and inconsistent error handling. A future refactor should use one shared Web Push client module, but only after the Worker API contract has been verified.

### B. External Worker is outside the repository

The Worker source is not present in the GBD repository tree. Its deployment is external and cannot be safely modified through this repository audit. Do not guess its code, endpoints, bindings, or authentication behavior.

### C. Unsubscribe / device removal path not found

The inspected client files do not show a corresponding Worker unsubscribe endpoint or a `PushSubscription.unsubscribe()` flow. This may leave stale device subscriptions unless cleanup is handled by the Worker or another backend path. Confirm the Worker implementation before changing anything.

### D. Notification privacy and authorization need backend verification

The Worker must validate Firebase ID tokens server-side and authorize the caller for each recipient/conversation/message. It must not trust client-supplied UIDs, conversation IDs, message IDs, names, or photos without checking access against trusted data.

Notification payloads should avoid exposing message contents or sensitive personal information on a locked device unless the user has explicitly enabled such previews.

### E. Test isolation requires a separate Worker environment

Firebase emulators do not emulate this Cloudflare Worker or the browser's Web Push service. For safe end-to-end testing, use a separate test Worker deployment, separate KV namespace/secrets/VAPID key pair, and synthetic test users/subscriptions. Do not point emulator tests at the production Worker.

If a separate Worker environment cannot be created, mock the Worker API in the isolated test harness and clearly mark real push delivery as untested.

### F. Browser push subscription itself is not a Firebase emulator feature

The browser Push API requires a secure context and a supported browser. Localhost is generally treated as a secure context, but a remote phone testing a computer-hosted emulator needs a secure, reachable test origin and valid Worker/test endpoint arrangement. Do not assume that a local Firebase emulator alone makes push notifications work.

## 6. Recommended next step

Obtain and review the deployed Cloudflare Worker source/configuration for `gbd-call-notifications`, including its route handlers, Firebase Admin token verification, KV bindings, VAPID secrets, subscription storage/cleanup, CORS policy, and authorization checks.

Only after that review should a separate test Worker environment be planned. Do not change the production Worker or its KV namespace during this stage.

## 7. Safety status

- No GBD application code changed.
- No Cloudflare Worker or KV namespace changed.
- No Firebase configuration, rules, data, or accounts changed.
- No CLI commands run, no emulator started, and no tests run.
- No deployment or production change.
