# Unified Account, Profile and Username Firestore Write Matrix

**Status:** review-only source audit; not a production rules validation.
**Branch:** `review/education-autocomplete-only`
**Production impact:** none. No application code or production rules changed.

## Scope and evidence boundary

This matrix consolidates the account, member-profile, and username write paths already inspected in this review. The exact live-production `firestore.rules` source is not present in the repository branch, and the review fixture is not the production ruleset. Therefore, this document records client-side operations and the tests required; it does not label any production operation as allowed or denied.

## Write-operation matrix

| Area / entry point | Document path(s) | Client operation and notable fields | Atomicity / failure behavior | Required rules validation |
|---|---|---|---|---|
| Email registration — pending account | `users/{uid}` | Transaction writes initial marker including `authMethod: "email"` and `registrationCompleted: false` | Part of registration flow; completion follows separately | Owner create/update shape, timestamp, and allowed fields |
| Email registration — completion | `users/{uid}` | Writes `registrationDetails`, `profileVisibility`, `registrationCompleted: true` | Separate completion transaction | Nested map fields, allowed top-level keys, update restrictions |
| Email / Google / phone sign-in and recovery | `users/{uid}`, `publicProfiles/{uid}`, sometimes `usernames/{handle}` | Shared helper can create/update private user, public profile, and reserve a username; Google/phone include provider fields | Transaction; a denied public-profile or username write can fail the sign-in/recovery helper even when authentication succeeded | Existing-user update, missing-user create, public-profile write, reservation ownership and `getAfter()` consistency |
| Member profile save | `users/{uid}`, `publicProfiles/{uid}`, `friendsProfiles/{uid}` | Batch writes private profile and public/friends projections; includes profile details, privacy-filtered fields, photo URLs, bio, and legacy-field deletions | One atomic batch: one denied write rejects all three writes; client restores prior in-memory profile state | All three path matches, field allowlists, nested map constraints, delete-field behavior, projection privacy |
| Member profile initialization fallback | `users/{uid}` | Fallback create includes `uid,email,displayName,status,createdAt,lastSeen` | Background initialization; failure may be logged while page continues | Create allowlist and required fields; compare with canonical registration payload |
| Username initialization | `usernames/{handle}`, `publicProfiles/{uid}` | Transaction reserves first available generated handle and merges username/profile fields | Atomic transaction; existing public username currently returns early without confirming reservation integrity | Reservation create schema, uniqueness, public-profile update, missing/mismatched reservation repair |
| Username change | `usernames/{newHandle}`, `usernames/{oldHandle}`, `publicProfiles/{uid}` | Transaction creates new reservation, updates public username, and deletes old reservation when changed | Atomic transaction; local username changes after transaction | Create, update, delete permissions; owner checks; handle validation; old/new reservation consistency |
| Public-profile synchronization | `users/{uid}`, `publicProfiles/{uid}`, `friendsProfiles/{uid}` | Effective `syncPublicProfile()` delegates to `save({})` | Uses the same atomic batch as profile save | Same three-path checks as profile save; verify no unintended field mutation |

## Key compatibility risks to resolve against the exact production rules

1. **Different user-document creation shapes:** registration, recovery, and member fallback initialization do not necessarily send identical field sets.
2. **Public profile is written during sign-in:** the shared account helper may write `publicProfiles/{uid}` even for an already-existing private user.
3. **Three-document profile batch:** a rule mismatch on `friendsProfiles/{uid}` or either other document blocks the entire save.
4. **Projection field coverage:** the client projects photo gallery and privacy-filtered personal details; rules must deliberately support the intended schema without exposing private fields.
5. **Field deletion:** profile writes remove legacy keys using delete-field transforms. Test the resulting affected-key behavior in the emulator.
6. **Username reservation lifecycle:** creation, ownership, rename, deletion, and missing-reservation repair must remain consistent with the public profile username.
7. **Timestamp checks:** test server timestamp values against any `request.time` requirements.
8. **Read-after-write verification:** the UI should only report full success after verifying the private document and both projections; current paths do not all perform equivalent readback checks.

## Consolidated emulator test matrix

Run these against the exact production rules copied into an isolated emulator fixture, not against a hand-written approximation:

- [ ] New email registration pending marker: owner succeeds; another user fails.
- [ ] Email registration completion: valid nested maps succeed; malformed or unauthorized fields fail.
- [ ] New Google account creation and completion.
- [ ] New phone account creation and completion.
- [ ] Existing email sign-in with an existing private document and public profile.
- [ ] Existing sign-in when public profile is missing.
- [ ] Recovery when private user document is missing.
- [ ] Member fallback create with its exact payload.
- [ ] Profile batch succeeds when all three documents are valid.
- [ ] Profile batch is fully rejected when any one of the three writes is denied.
- [ ] Public-only, friends-only, and private values project to the correct documents.
- [ ] Changing visibility from public/friends to private removes stale projected values.
- [ ] Legacy-field delete transforms are accepted and do not leave stale data.
- [ ] Username reservation creation binds the handle to the authenticated UID.
- [ ] Concurrent reservation attempts cannot claim the same handle.
- [ ] Username rename creates the new reservation, updates public profile, and releases the old reservation atomically.
- [ ] Existing public username with missing reservation is detected and safely repaired.
- [ ] Existing reservation owned by another UID is never overwritten or deleted.
- [ ] Server timestamps satisfy the production timestamp rules.
- [ ] All three profile documents read back with the expected values after save.

## Safe next implementation sequence

1. Obtain and preserve the exact currently deployed production rules as a read-only baseline.
2. Copy that exact rules text into an isolated emulator test fixture; do not substitute `firestore.rules.candidate` or `firestore.rules.review-fixture`.
3. Add the tests above, then run them and record each actual pass/fail result.
4. Only after the results are reviewed, prepare a separate proposed rules patch and/or client payload correction on the review branch.
5. Keep production unchanged until the user explicitly approves a production deployment.

## Current conclusion

The client has multiple account creation and profile projection paths with different payload shapes. The three-document profile batch and shared sign-in helper are especially important because a rules denial can interrupt a broader user flow. The nine existing CI tests passed only against the isolated review fixture; they do not validate these flows against the live production rules.
