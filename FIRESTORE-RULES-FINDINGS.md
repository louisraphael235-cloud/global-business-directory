# GBD Firestore Rules — Review Findings

**Baseline:** `firestore.rules.review`  
**Branch:** `review/approved-home-feed-message-design-dec28`  
**Target project:** `gbd-rebuild`  
**Status:** static review only; emulator tests not yet run; nothing deployed.

## Critical — profile privacy boundary

1. `/publicProfiles/{userId}` permits all active users to read the entire document. Its allowed fields include age, gender, school history, profession, qualification, country, city, company, position, hometown, website, relationship status, religion, hobbies, interests, languages, life events, and custom details. Firestore rules cannot hide selected fields within a readable document. A private/friends visibility setting stored in `users/{userId}.profileVisibility` does not protect a copy placed in `publicProfiles`.
2. `/friendsProfiles/{userId}` permits a mutual friend to read the entire document. The writer must copy only fields explicitly set to friends visibility. The rules currently do not enforce that relationship between the private source and the public/friends projections.
3. Required design: keep private source data in `users/{uid}`; publish only public fields in `publicProfiles/{uid}`; put only friends-visible fields in `friendsProfiles/{uid}`. The client must build projections from visibility settings, and rules must validate the allowed projection contract. Do not add field-level privacy assumptions to Firestore rules.

## High — client-authored missed-call events

4. `validMissedCallEvent` accepts a client-created `missed` event when a call document is ended and has no `acceptedAt`. This does not prove the callee actually missed the call: caller cancellation, setup failure, or race conditions can satisfy the same test. The client should not be trusted to decide the authoritative missed outcome.
5. Interim safe policy: deny client-created `missed` events until a trusted backend records an authoritative outcome. Preserve declined/completed only after testing their exact client contract. A backend timeout/acceptance race handler is a separate required task.

## High — optional videos field

6. `validPostVideos()` safely obtains the optional field with `get('videos', [])`, but the post-create expression later reads `request.resource.data.videos.size()` directly. A text-only or image-only post that omits `videos` may fail evaluation. Use the same safe default for the non-empty-content check, e.g. `request.resource.data.get('videos', []).size()`, then test omitted, empty, and populated values.

## Medium — hidden-for toggle

7. `validHiddenForChange()` only permits the caller's own `hiddenFor[uid]` value to become true. It does not permit changing it back to false, so unhide may be impossible through this rule. The fix must constrain the changed key to the authenticated UID and validate a boolean value, while preventing changes to another participant's key. Confirm the client stores false or removes the key before choosing the exact rule.

## Medium — incomplete document validation

8. Business creation currently checks only `ownerId` and `status`; it does not enforce a field allowlist, required field types, lengths, or timestamps. Tightening this safely requires matching the actual business creation payload and update flows. Do not invent an allowlist without inspecting the client writer.
9. Favorites creation checks ownership but does not enforce a strict field allowlist or document ID convention. Inspect the actual favorite writer before tightening.
10. Review creation similarly checks reviewer ID and pending status but has no complete field allowlist or timestamp contract. Inspect the client writer before tightening.

## Other observations

11. `validOwnListChange` allows one UID to be added or removed from each supported conversation list. This is intentionally broad for typing/archive/mute/pin but should be regression-tested with malformed existing data and attempts to modify another participant's membership.
12. `validUnreadCountsChange` contains a self 0→1 branch and a self reset-to-zero branch. Preserve these only after tests confirm intended sender/recipient update flows; test that users cannot set arbitrary counts or modify the other participant's count except the permitted +1.
13. Cloudinary URL prefix checks do not prove that an uploaded asset is an image/video/audio of an allowed size, duration, or content. Firestore rules cannot inspect the remote asset. Those controls require trusted upload enforcement and/or backend validation.
14. Stories are not present in this ruleset. Keep story writes denied until the complete story schema, audience logic, expiry enforcement, media upload constraints, and viewer-write contract are implemented.
15. No notification collection rules are present here. Do not add broad notification permissions without inspecting the actual notification writers and schema.

## Proposed correction sequence

1. Resolve profile projection/privacy architecture and client sync contract.
2. Fix the optional videos access using a default-safe read.
3. Confirm and fix hidden-for unhide behavior against the client payload.
4. Move authoritative missed-call classification to a trusted backend; block client-authored missed events in the interim.
5. Inspect business, favorite, and review client writers, then write exact field/type validators.
6. Run Firestore Emulator compilation and the full test matrix in `FIRESTORE-EMULATOR-TEST-PLAN.md`.
7. Review the complete diff and obtain explicit release approval before any production deployment.

## Safety status

- The exact rules supplied by the owner are preserved as the review baseline.
- No production rules, Firebase project configuration, app code, Worker, Hosting, or Realtime Database files were changed by this review.
- No emulator tests have been run yet.
- Do not deploy this review rules file.
