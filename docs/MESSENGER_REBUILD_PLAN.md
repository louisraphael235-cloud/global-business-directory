# GBD Messenger Rebuild

## Goal

Replace the fragile, page-sized messaging implementation with a modular Messenger while preserving existing Firebase Authentication accounts, conversation documents, message documents, and call records. The live site must not be switched over until the replacement passes the acceptance checks below.

## Current repository baseline

- Main implementation: `messages.html` (large single-page module; approximately 2,054 lines in the inspected revision).
- Firebase JS SDK: 11.10.0.
- Presence integration: `/presence.js`.
- Push handling: `/service-worker.js`.
- Existing call notification worker: Cloudflare Worker endpoint configured by the current page.
- Existing call transport: WebRTC with the existing Metered TURN service.
- The development branch is `rebuild/gbd-messenger-foundation`.

## Existing Firestore contract (preserve unless separately reviewed)

### Conversations

Collection: `conversations/{conversationId}`

Existing required fields include `businessId`, `businessName`, `customerId`, `customerName`, `ownerId`, `ownerName`, `participants`, `lastMessage`, `createdAt`, and `lastMessageAt`. Member-to-member chats use `conversationType: "member"` and an empty `businessId`.

Participant-scoped optional fields already covered by the supplied rules include:
- `unreadCounts`
- `typingUsers`
- `archivedBy`
- `mutedBy`
- `pinnedBy`
- `chatWallpaper` and `wallpaperUpdatedAt`

The rules limit each participant-list mutation to a single membership change. The client must preserve that contract and must not replace whole lists with stale snapshots.

### Messages

Collection: `conversations/{conversationId}/messages/{messageId}`

Currently permitted message fields:
- Required: `senderId`, `senderName`, `text`, `createdAt`
- Optional: `mediaType`, `mediaUrl`, `durationSeconds`, `replyTo`, `forwarded`, `forwardedFrom`

The rules currently permit `mediaType` values `image` and `audio`; audio duration is limited to 1–300 seconds and media URLs must use the approved Cloudinary host/path. Text is limited to 2,000 characters. Replies and forwards have explicit shape constraints.

Permitted updates include:
- Recipient-side delivery/read markers: `deliveredTo`, `readBy`
- Save/unsave: `savedBy`
- Sender edit: `text`, `edited`, `editedAt`
- Sender delete-for-everyone: `text`, `mediaUrl`, `mediaType`, `deletedForEveryone`, `deletedBy`, `deletedAt`

The current rules do not provide per-user message deletion, video/file attachments, reactions, or arbitrary new message fields. Do not ship those features by writing unsupported fields or weakening the default-deny policy. Either keep them out of the first compatible release or propose a narrowly scoped rules change for separate approval.

### Calls and signaling

Collection: `calls/{callId}`; signaling subcollection: `calls/{callId}/signaling/{signalId}`.

The rules allow the existing two-person call document fields and the statuses/transitions for ringing, accepted, rejected, and ended. Voice-to-video upgrade is permitted only after acceptance. Signaling kinds are restricted to offer, answer, ICE, and the two upgrade signal kinds. Keep call writes server-timestamped and participant-scoped.

## Findings requiring implementation attention

1. Call creation currently races Firestore `addDoc` against a 20-second timeout. If the timeout wins, the underlying write can still finish later. Replace this with a bounded operation that also handles late completion and cleans up any created ringing call.
2. Incoming call listening is initialized from the Messages page. A push notification can open Messages, but the current service worker does not answer calls; it only opens/focuses the page.
3. The service worker currently has no Answer/Decline notification actions. Browser support and native-platform background-call behavior must be described honestly.
4. A Metered TURN API key is present in browser-side code. Treat it as exposed. Move credential retrieval behind a server-side endpoint using the existing Cloudflare Worker infrastructure and a secret configured outside the repository. Do not commit API keys or other secrets.
5. Keep media acquisition, peer connection, signaling subscriptions, call state, ringtone, and cleanup under one call-session controller so all exit/error paths release tracks and listeners.
6. Speaker routing differs across browsers and devices. Detect supported output-routing APIs and expose a truthful unsupported state rather than showing a nonfunctional control.
7. Preserve Cloudinary as the existing media host. Do not require Firebase Storage or a paid Firebase plan for this rebuild.

## Proposed modular structure

- `/messenger/core/`: Firebase conversation/message repositories, validation, timestamps, and subscription lifecycle.
- `/messenger/ui/`: inbox, conversation view, message actions, composer, attachment previews, and accessible controls.
- `/messenger/calls/`: call-session state machine, WebRTC transport, signaling, device controls, and deterministic cleanup.
- `/messenger/notifications/`: push registration, incoming-call routing, missed-call notices, and notification permission state.
- `/messenger/settings/`: chat wallpaper, message text color, mute/archive/pin, and privacy preferences.
- `/messenger/index.js`: page bootstrap and compatibility adapter for the existing `messages.html`.

These modules are to be introduced alongside the current page first. The old page remains the fallback until the replacement is integrated and tested.

## Delivery sequence

1. Freeze and document the current data contract; add automated/static checks for message payloads and call state transitions.
2. Extract conversation/message repository functions without changing the UI or Firestore schema.
3. Build the new inbox and chat UI against the existing repository layer.
4. Add message actions and media flows supported by the current rules.
5. Extract the call controller and repair timeout, offer/answer, subscription, and cleanup paths.
6. Secure TURN credential delivery through the existing server-side worker.
7. Integrate push/deep-link behavior and missed-call recovery.
8. Run two-account tests on Android Chrome and iPhone Safari, plus desktop browsers where available.
9. Switch the live page only after the acceptance checklist passes.

## Acceptance checklist

- Existing users can sign in and see their existing conversations.
- Both participants can exchange text messages without duplicate or disappearing messages.
- Delivery/read markers and unread counts remain participant-scoped.
- Reply, forward, edit, save, copy, and delete-for-everyone work within the existing rules.
- Image and audio messages work with the existing Cloudinary URL restrictions.
- Archive, mute, pin, typing, wallpaper, and block/report behavior remain functional.
- Voice and video calls can be started, received, accepted, rejected, ended, and cleaned up on both sides.
- Camera/microphone permission denial and network loss leave no stuck call overlay or active media tracks.
- A missed call is recoverable when the recipient returns to Messages.
- No TURN secret or other private credential is present in browser-delivered source.
- No change to live Firestore Rules, Firebase billing, or paid services occurs without separate explicit approval.
- Live deployment is not performed until the user is shown the tested result and approves the switch.

## Platform boundary

The website can support foreground and push-assisted call flows where the browser and operating system permit them. Reliable native-style incoming calls while the browser is fully closed require platform-specific native capabilities (for example, Android foreground-call handling and iOS PushKit/CallKit) and separate app distribution/account setup. This web rebuild must not claim to provide those native guarantees.


## Implementation progress

### Completed on the development branch

- Added a client-side contract validator for current message and call payloads.
- Added automated tests for supported and unsupported payload shapes.
- Added a Firestore repository module for conversation/message subscriptions and permitted message operations.
- Routed the existing inbox subscription and chat-history subscription through the repository.
- Routed text and Cloudinary image/audio message creation through the repository.
- Routed delivery/read receipts and conversation unread reset through the repository.
- Added tests for repository membership checks, snapshot normalization, message creation, and participant-scoped preferences.
- Added a GitHub Actions workflow for the contract and repository test files. An earlier run completed successfully; the latest incremental changes still require a fresh confirmed run.

### Not yet completed

- The old UI still contains direct Firestore writes for some actions (forward, edit/delete/save, archive/mute/pin, typing, wallpaper, and missed-call records). These should be migrated one group at a time.
- Call signaling and call lifecycle remain in the existing page and have not yet been extracted into the call controller.
- TURN credential protection and worker-side credential delivery are not yet implemented.
- No live deployment or Firestore Rules change has been made.


### Additional implementation progress

- Routed message save, edit, delete-for-everyone, and forward actions through the repository.
- Routed typing status, wallpaper persistence, archive, mute, pin, and chat-open read reset through the repository.
- Added participant-checked conversation preview and wallpaper writes.
- Added tests for wallpaper, pin, and archive operations.
- Bulk message deletion and the inbox's manual "mark unread" action still need a rules-compatible implementation. The supplied Firestore rules currently only allow a member to reset their own unread count to zero; they do not allow setting it to a positive value.
- Latest changes remain on the development branch; they have not been deployed to Firebase Hosting.


### Call-system extraction started

- Added a deterministic local call lifecycle state machine and a single-use cleanup registry in `messenger/calls/state.mjs`.
- Added tests for legal/illegal transitions, reverse-order cleanup, and cleanup after individual failures.
- Added a call-module README documenting the boundary between local UI states and the existing Firestore call statuses.
- Expanded the existing GitHub Actions test command to include the new call tests.
- This is the safe foundation only: the legacy WebRTC code and UI are not yet switched to this module. The next step is the Firestore call gateway and injected WebRTC session controller.


### Firestore call gateway added

- Added `messenger/calls/repository.mjs` for call document creation, participant-scoped subscriptions, permitted status transitions, voice-to-video document updates, and signaling writes.
- The gateway mirrors the supplied deployed rules: exact ringing document fields, allowed status values, acceptedAt/updatedAt timestamps, and offer/answer/ICE/upgrade signal kinds.
- Added unit tests for the call document contract, recipient-only accept/reject behavior, participant validation, and signaling document shapes.
- The existing `messages.html` call flow is intentionally not yet switched over. Next is injected WebRTC session management, then a controlled page integration.
- TURN credential protection remains a production blocker; no credential is reproduced in the repository documentation or user-facing output.


### WebRTC session controller added

- Added an injected WebRTC session controller in `messenger/calls/session.mjs` for outgoing offers, incoming acceptance/answers, ICE exchange and candidate queuing, microphone mute, camera toggle, camera switching, voice-to-video upgrade, and teardown.
- Added fake-device/fake-peer tests for outgoing setup, incoming acceptance, media controls, remote-offer answering, and cleanup.
- The controller remains isolated from `messages.html`. It has not been tested against real devices or two live Firebase accounts, and it is not ready for deployment.
- The GitHub Actions contract test run for the newest session-test commit was observed as in progress; do not treat it as passed until a completed successful result is recorded.


### Call-screen integration checkpoint

- The Messages page now imports the call repository and WebRTC session controller.
- The existing voice/video buttons start sessions through the new controller; incoming calls are accepted/rejected through the repository; end, mute, camera toggle, camera switch, and voice-to-video upgrade are routed through the controller.
- The existing call overlay is reused, and local/remote streams are attached to its video elements. Existing incoming-call push notification delivery remains in place.
- The integration currently uses public Google STUN servers only. This is a safe connectivity baseline, not a replacement for TURN on restrictive mobile networks. Do not re-enable the exposed Metered credential in client code; a protected server-side TURN credential endpoint is still required.
- The contract-test workflow for commit `046f4e005b339386767b3a28efcbbd158c1c6b3a` reported the test step successful; the overall job was still completing its cleanup when checked.
- The branch is not deployed. Next validation must include syntax checks, Firebase rule compatibility, two signed-in accounts, and real Android/iPhone browser tests before any production release.


### Firestore-rule review and credential cleanup

- Reviewed the call repository writes against the deployed rules supplied in the conversation: call creation uses the required participant and field shape; status changes use the permitted transitions and server timestamps; signaling writes use sender/recipient/kind/payload/createdAt and only the supported signal kinds.
- Added repository tests for callee-only rejection, participant ending an active call, and rejection of an already-finished call.
- Removed the obsolete direct WebRTC engine and its embedded Metered TURN credential from the current development-branch Messages page. The new controller no longer calls the Metered credentials endpoint from the browser.
- Important security note: removing a credential from the latest file does not erase it from existing Git commit history or from the already deployed live website. The Metered credential should be rotated/revoked in the Metered dashboard before any release, and the live website should not be updated with the old credential. No secret value is recorded in this plan.
- Automated tests do not execute against the user's live Firestore project. Real two-account Firebase testing and mobile device testing remain required; no live Firestore writes or rule changes were made.


### Protected TURN client integration

- Added `messenger/calls/ice-config.mjs`: requests `/turn-credentials` from the existing call Worker using the signed-in Firebase ID token in the Authorization header; it requires a valid TURN relay response and uses public STUN only as a safe fallback.
- Connected the Messages call-session factory to this client. Calls will continue with STUN if the protected Worker endpoint is not yet deployed or returns an error.
- Added unit tests for authenticated requests, invalid responses, missing tokens, and fallback behavior. CI passed for the integration commit.
- Remaining prerequisite: update the existing `gbd-call-notifications` Worker additively with a `GET /turn-credentials` route. That route must verify the Firebase ID token, request short-lived credentials from the existing TURN provider using a Worker secret, return only `{ iceServers: [...] }`, and never expose the provider API key. Preserve the existing `/notify` and `/notify-message` routes and KV binding. The Worker source is not stored in this repository, so it must be inspected before modifying it; do not replace the Worker from a guessed template.
- No Worker deployment, live website deployment, Firebase rule change, or paid service change has been made.
