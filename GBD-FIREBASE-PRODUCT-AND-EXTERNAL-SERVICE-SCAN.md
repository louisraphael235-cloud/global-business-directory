# GBD Firebase Product and External-Service Dependency Scan

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Status: Static scan completed for the repository's identified application source files. No application code changed.

## Scope

Follow-up to:
- `GBD-REPOSITORY-WIDE-FIREBASE-INITIALIZATION-INVENTORY.md`
- `GBD-SHARED-FIREBASE-BOOTSTRAP-DESIGN.md`

The scan revisited the 27 files with Firebase initialization/service access and checked service workers and remaining source/config files for additional Firebase SDK products, emulator connection calls, Firebase REST endpoints, and browser push APIs.

## Confirmed Firebase products used

### 1. Firebase Authentication
Used throughout member and admin routes. Member and admin app instances must remain distinct as described in the bootstrap design.

### 2. Cloud Firestore
Used for application data, profiles, posts, businesses, conversations, notifications, call metadata, and WebRTC signaling records. The exact data-model and security-rules compatibility issues are documented in the existing Firestore audit reports.

### 3. Realtime Database
Confirmed in `presence.js` through the Firebase Realtime Database SDK and `getDatabase(app)`. It uses the live project's regional database URL in its current configuration. Presence tests therefore need the Realtime Database emulator as well as Auth and Firestore.

## Products not found in the scanned source

No Firebase SDK imports or service initialization calls were found for:

- Firebase Storage (`firebase-storage`, `getStorage`, upload/download SDK methods).
- Firebase Cloud Messaging (`firebase-messaging`, `getMessaging`).
- Cloud Functions (`firebase-functions`, `getFunctions`).
- Firebase Analytics.
- Firebase App Check.
- Firebase Performance Monitoring.

Important qualification: Firebase configuration objects include a `storageBucket` value in multiple files. That is configuration metadata only; this scan did not find the Firebase Storage SDK being imported or used. It does not prove that no indirect or dynamically loaded integration exists outside the scanned source.

## Push notifications: browser Web Push, not Firebase Messaging

`service-worker.js` contains a browser service-worker notification flow using the Web Notifications API and service-worker registration mechanisms. The source handles incoming push events and displays notifications with `showNotification`. The scanned service worker does not import the Firebase Messaging SDK or initialize Firebase.

This means the existing push path should be treated as a separate Web Push integration. It must be traced to its subscription/dispatch backend and tested independently; do not add Firebase Cloud Messaging emulator wiring unless a later scan confirms FCM use.

## WebRTC and calling

`communication.js` uses browser WebRTC APIs such as `RTCPeerConnection`, media tracks, and ICE candidates. Firestore stores call/session metadata and signaling records. The media transport itself is not a Firebase product emulator. Emulator testing should validate the Firestore signaling workflow with synthetic accounts, while actual device-to-device media tests require a reachable test environment and appropriate network/TURN configuration.

## Other external-service considerations

- The Firebase Storage bucket name is present in configuration, but no Firebase Storage SDK calls were found.
- The scan did not find Firebase REST endpoint usage such as Identity Toolkit, Secure Token, or direct Firestore REST requests in the inspected files.
- The service worker's generic `fetch()` calls are for web asset/network handling and do not by themselves indicate a Firebase service dependency.
- Third-party integrations and custom notification/call backends may still require separate test credentials or safe mocks. They are not automatically isolated by Firebase emulators.

## Emulator scope based on current evidence

Required for the Firebase services confirmed in source:

1. Auth emulator.
2. Firestore emulator.
3. Realtime Database emulator.

Not currently justified by this scan:

- Storage emulator.
- Cloud Messaging emulator.
- Functions emulator.
- Analytics/App Check/Performance emulator setup.

Do not add unused emulator products merely because a storage bucket or other Firebase config field exists. Revisit this decision if a later code path imports or dynamically loads those SDKs.

## Remaining caution

This is a static source scan, not a runtime network trace. It cannot rule out:
- Dynamically imported SDK modules.
- Integrations loaded from remote scripts.
- Calls performed by a backend/worker outside this repository.
- External service dependencies hidden behind generic helper functions.

Before emulator implementation, inspect the complete service-worker push subscription path and identify any backend endpoints used for subscription registration and notification delivery.

## Safety status

- No application source code changed.
- No Firebase config, rules, indexes, account, or data changed.
- No Firebase CLI command run.
- No emulator started and no tests run.
- No deployment or production change.
