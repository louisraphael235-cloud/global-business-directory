# GBD Firestore Emulator Test Plan

**Target:** isolated review project `gbd-rebuild`  
**Status:** test plan only; not executed  
**Production:** no deployment or production changes are authorized by this file.

## Preconditions

- [ ] Recover the exact complete owner-supplied rules source.
- [ ] Create `firestore.rules.review` by applying only reviewed changes to that source.
- [ ] Confirm the review CLI configuration uses only the Firestore rules file and does not configure Hosting or Realtime Database deployment.
- [ ] Confirm all emulator commands explicitly use project ID `gbd-rebuild`.
- [ ] Confirm Firebase CLI and emulator versions.
- [ ] Keep the default `.firebaserc`, `firebase.json`, client Firebase configuration, and production project untouched.
- [ ] Seed two test users and the minimum documents required by each test. Never use real user data.

## Rules compilation and baseline

- [ ] Firestore emulator starts with `firestore.rules.review`.
- [ ] Rules compile without syntax or function errors.
- [ ] Unauthenticated access is denied except where the existing rules explicitly allow public reads.
- [ ] Catch-all rule denies all unmatched reads and writes.
- [ ] Admin-only paths reject ordinary users and allow only the configured test admin.
- [ ] Inactive/suspended account behavior matches the existing policy.

## Profile privacy

- [ ] Owner can read and update their private `users/{uid}` document.
- [ ] Another user cannot read private user data.
- [ ] Public profile document contains only fields intended for public disclosure.
- [ ] Friends-only fields are stored separately and readable only by mutual friends.
- [ ] Private/Only-me fields are never copied into public or friends-readable documents.
- [ ] User cannot change another user's profile or visibility settings.
- [ ] Visibility values and field names match the existing client schema; do not invent customDetails subfield rules.

## Conversation and message regression tests

- [ ] Conversation creation and membership checks.
- [ ] Normal text message create.
- [ ] Image and audio message create with existing allowed fields.
- [ ] Forwarded message contract.
- [ ] Arbitrary extra message fields denied.
- [ ] Read receipts and unread-count changes.
- [ ] Own unread count 0→1 allowed only if the reviewed helper change is present.
- [ ] Own unread count 1→0 remains allowed.
- [ ] Own unread count 0→2 denied.
- [ ] Other participant unread count can only change through the existing narrowly authorized increment.
- [ ] Saved-message, edit, delete-for-everyone, typing, archive, mute, pin, and wallpaper behavior.
- [ ] Batch behavior: if one write is denied, the entire batch is rejected.

## Calls and signaling

- [ ] Existing ringing, accepted, ended, declined, and signaling transitions still obey the original contract.
- [ ] Caller cancellation does not create a missed-call event.
- [ ] Callee decline does not also create a missed-call event.
- [ ] Media/setup failure is not labeled missed.
- [ ] Accepted call completion is not labeled missed.
- [ ] A genuine missed outcome can only be recorded after a trusted backend sets the authoritative outcome.
- [ ] Client attempts to set `callOutcome: 'missed'` are denied.
- [ ] Event identity, audience, call ID, conversation ID, participant IDs, direction, call type, peer name, timestamp, and exact key allowlist are validated.
- [ ] Duplicate event attempts are handled idempotently.
- [ ] Timeout/acceptance race is tested once the trusted backend exists.

## Other collection regression tests

- [ ] Businesses: owner/admin access, approval state, and existing field contract.
- [ ] Usernames: uniqueness/ownership behavior.
- [ ] Reviews and favorites.
- [ ] Support reports and community reports.
- [ ] Posts, comments, reposts, and follows.
- [ ] Directory categories and site announcements.
- [ ] Admin activity.
- [ ] Every collection retains its original match block and intended permissions.

## Known feature gaps — do not silently open access

- Stories are not implemented in the supplied rules source; keep writes denied until the story schema, expiry enforcement, media policy, and viewer authorization are ready.
- Top-level notifications rules were not present in the supplied rules source; do not add broad notification access without inspecting the actual notification schema and writers.
- Firestore rules cannot verify Cloudinary upload file size, video duration, or media contents. Those controls require trusted upload enforcement.
- The current home UI and the requested 20-image/5-video feed limits must be reconciled with actual client behavior; rules limits alone do not implement the upload UI.

## Acceptance gate

The review is not ready for release until:
1. All existing rule sections are preserved.
2. All tests above pass, with documented intentional exceptions.
3. The full diff is reviewed for privilege expansion.
4. Two-account integration tests pass against the isolated project.
5. The owner explicitly approves release.

**Never run `firebase deploy` as part of this test plan.**
