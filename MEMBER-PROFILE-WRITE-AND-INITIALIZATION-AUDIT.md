# Member profile write and initialization audit

**Branch:** `review/education-autocomplete-only`  
**File inspected:** `member.html`  
**Safety:** Static source inspection only. No code, rules, production data, or deployment was changed.

## Exact shared save operation

The shared `save(changes)` function creates one Firestore write batch containing three merge writes:

1. `users/{uid}`: caller changes plus `updatedAt: serverTimestamp()`.
2. `publicProfiles/{uid}`: user ID, username, display name, profile and cover photo URLs, up to 10 Cloudinary photo URLs, bio, public-visible personal details, deletion operations for legacy address/date-of-birth/school fields, and updated timestamp.
3. `friendsProfiles/{uid}`: user ID, friends-visible personal details, deletion operation for residential address, and updated timestamp.

The batch is atomic: if any one write is denied, none of its writes should commit. The client restores its prior in-memory profile data and rethrows the error.

After a successful commit, the function reads all three documents. If any document is missing, it reports a confirmation error. If the read-back itself fails, it reports that the write was saved but asks the user to refresh to confirm the latest values. This distinction should remain explicit in the UI.

## Additional confirmed risks

1. The save function always writes all three documents, even for a bio-only or single-photo change. Thus a rule denial on either projection can block unrelated profile edits.
2. The friends projection is written unconditionally, even if no field is configured as Friends-visible.
3. The public projection includes `photos` and dynamically generated personal-detail keys. The exact live rules must explicitly allow and validate the intended schema.
4. The friends projection includes dynamic personal-detail keys. The exact live rules must permit the fields and collection path.
5. The save function performs a full three-document read-back, but the main `saveAll()` handler subsequently reads only `users/{uid}` before showing its final success message. The UI should not claim all projections were confirmed unless that verification is actually completed.
6. `changeMemberUsername()` runs after the profile batch as a separate transaction. A username failure does not roll back already-saved profile details; the UI currently communicates this as a warning.
7. `ensureMemberUsername()` can create a username reservation and merge a public profile containing `photos`, while also issuing delete-field operations for legacy fields. This is another write path that must be covered independently.
8. The missing-private-document fallback in the auth initialization handler uses `setDoc(..., {merge:true})` with `uid,email,displayName,status,createdAt,lastSeen`. This differs from the normal registration payload and must be reconciled with the authoritative create/update rules.
9. Username setup and public-profile synchronization run as an initialization background task. A failure is currently logged as an optional setup failure, while the page may still render the personal profile. This can leave username/public projection setup incomplete without a prominent user-facing recovery action.

## Required tests added to the unified matrix

- Bio-only save while the friends projection is denied.
- Save with no Friends-visible fields.
- Save where public projection is denied.
- Save where friends projection is denied.
- Successful batch followed by failed read-back.
- Initialization with a missing private user document.
- Initialization with an existing private user but missing public profile.
- Username reservation created during initialization.
- Public projection synchronization with existing legacy fields.
- Username change failure after profile save, verifying the UI reports the two outcomes separately.

## Checkpoint

- Registration write-path audit: complete.
- Member profile save payload audit: complete.
- Three-document batch and initialization audit: complete.
- Exact allow/deny compatibility: still blocked pending the verbatim live-production Firestore rules.
- Client code and Firestore rules: unchanged.
- Production: untouched.


## Follow-up: registration and initialization cross-check

Reviewed `account.html` (review branch) and the relevant `member.html` write paths.

### Registration/sign-in transaction

`saveUserProfile()` runs a transaction that reads `users/{uid}`, `publicProfiles/{uid}`, and candidate `usernames/{handle}` documents. It can create a username reservation, merge the private user document, and merge the public profile document. The public-profile merge includes delete-field operations for legacy address, residential address, date of birth, and school fields.

Email registration subsequently merges `registrationDetails`, `profileVisibility`, and `registrationCompleted: true`. Google and phone registration initially set `registrationCompleted: false` and later rely on the same onboarding completion flow. This makes create-vs-update permissions, allowed field lists, username transaction conditions, and delete-field semantics all relevant to account creation as well as profile editing.

### Member initialization

When `users/{uid}` is missing, `member.html` currently attempts a fallback merge containing `uid`, `email`, `displayName`, `status`, `createdAt`, and `lastSeen`. This is a separate write shape from the account registration helper and must be checked against the live create rule.

Initialization also calls `ensureMemberUsername()`, which may create a username reservation and merge `publicProfiles/{uid}` with `photos`, bio, profile image fields, and delete-field operations. It then calls `syncPublicProfile()` (the effective declaration delegates to `save({})`), which uses the three-document atomic batch described above.

### Three-document save remains the key failure boundary

The effective `save(changes)` batch writes:
1. `users/{uid}` with the requested changes and `updatedAt`;
2. `publicProfiles/{uid}` with the public projection and `updatedAt`;
3. `friendsProfiles/{uid}` with the friends-only projection and `updatedAt`.

A rejection of any one write rejects the entire batch. The source also confirms that the public and friends projections are derived from the current in-memory profile data and privacy selections. This is a likely place for a rules/schema mismatch, but the exact denied write cannot be established without running the actual production rules in an emulator or examining a specific Firestore error.

### Scope and safety

This is a static source audit only. No application code or production Firestore rules were changed. The isolated emulator fixture passing its tests does not establish compatibility with live production rules. Do not deploy or loosen rules based on this audit alone.


## Final field-level projection inventory

The member profile builds its public and friends-only projections from `registrationDetails` and `profileVisibility`. The projected detail fields include gender, age derived from date of birth, primary and secondary school, university, profession, professional qualification, country, city, company, position, hometown, website, relationship status, religion, hobbies, interests, languages, life events, and selected custom details. Only fields marked `public` are copied into `publicProfiles/{uid}`; only fields marked `friends` are copied into `friendsProfiles/{uid}`. Fields marked `private` are not copied into either projection.

The private user write retains the complete registration and privacy objects. The profile save also updates core public fields (username, display name, profile photo, cover photo, up to ten Cloudinary photo URLs, bio) and deletes legacy public address/date-of-birth/school fields. The friends projection deletes its legacy residential-address field.

### Additional compatibility checks required against exact production rules

- The create rule for `users/{uid}` must permit the fallback initializer's actual fields, or that initializer must be redesigned to use the canonical account-registration payload.
- The rules must explicitly authorize the `friendsProfiles/{uid}` path with owner-only writes and appropriate read restrictions; a missing match will cause the whole three-write batch to fail.
- The public-profile rule must permit the exact core projection fields and any selected public detail fields, or the projection must be aligned with the intended public schema.
- The private-user rule must permit the nested `registrationDetails` and `profileVisibility` updates, including all supported optional profile fields.
- Username reservation creation, username updates/deletes, and the public-profile username update must be tested together in transactions.
- Test privacy transitions in both directions (public to friends, friends to private, and public to private) to verify that stale values are removed from the previous projection.

No live rules or app source was changed. These are concrete test requirements, not proof that the current live rules reject any particular operation.
