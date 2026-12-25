# Owner-supplied Firestore rules: profile implementation review

Status: review only. The authoritative rules were supplied directly by the project owner in the conversation on 2026-12-25. They must be preserved as the baseline; do not deploy or replace them with the existing `firestore.rules.candidate`, which is a different ruleset and contains a hard-coded administrator UID.

## Confirmed blockers in the supplied rules

1. `users/{uid}` update allowlist currently permits only `displayName, photoURL, country, bio, showOnlineStatus, lastSeen`. The current profile editor writes `registrationDetails`, `profileVisibility`, and `updatedAt`; those updates are rejected.
2. `publicProfiles/{uid}` currently requires `uid` and permits only `uid, displayName, photoURL, country, bio, createdAt, updatedAt`. The current client writes `userId, username, displayName, profilePhoto, coverPhoto, photos, bio`, plus the public detail projection and `updatedAt`. The schemas do not match.
3. There is no `friendsProfiles/{uid}` match in the supplied rules. The default deny rule blocks the current client's friends projection write and all friends-profile reads.
4. The current profile editor writes the private user document, then the public projection, then the friends projection as separate writes. This is not atomic; a partial save can leave stale projections.
5. The supplied `follows` rules use IDs `followerUid__followingUid` and fields `followerId/followingId`. The current profile test and recorded client conventions use IDs `followerUid_user_targetUid` and fields `followerId/targetId/targetType`. This discrepancy must be reconciled against the actual follow/unfollow implementation before adding friends-only authorization. Do not grant friends-profile reads based on an unverified follow schema.
6. The supplied public profile read rule is `activeMember()`, so unauthenticated visitors cannot read these profiles. Confirm whether that is intentional for GBD's public directory before changing it; do not silently broaden access.

## Required profile-rule design

- Keep private profile details readable only by the owner and authorized admins.
- Extend the owner-only user update allowlist narrowly for the editor's fields, including `registrationDetails`, `profileVisibility`, and `updatedAt`; validate the nested maps, allowed keys, value types/lengths, allowed visibility values, and custom-detail count.
- DOB and residential address must remain private-only. Do not permit those fields in either public or friends projection.
- Match the actual client projection schema exactly: public/friends scalar fields are `gender, age, primarySchool, secondarySchool, university, profession, professionalQualification, country, city, company, position, hometown, website, relationshipStatus, religion, hobbies, interests, languages, lifeEvents, customDetails`. Public and friends custom details contain only `label,value` pairs, filtered by the corresponding indexed visibility.
- Public projection base fields written by the current client are `userId, username, displayName, profilePhoto, coverPhoto, photos, bio`, plus the public projection and `updatedAt`. It also issues delete transforms for legacy `address, residentialAddress, dateOfBirth, school` fields.
- Friends projection base fields are `userId`, plus the friends projection and `updatedAt`; it issues a delete transform for `residentialAddress`.
- Add friends-profile read authorization only after confirming the actual follow document ID and field schema; require reciprocal follows for mutual-friend access.
- Change the client to use one Firestore write batch for the private user doc and both projections. Use rules `getAfter()` to ensure each projection is consistent with the post-batch private document and its visibility map. Verify the batch by reading back all three documents after commit.
- Preserve every unrelated collection rule from the supplied owner rules verbatim. Do not simplify or broaden businesses, posts, messages, notifications, reports, or admin controls.

## Validation and release gates

1. Save the exact owner-supplied rules as the review baseline.
2. Create a separate candidate derived from that baseline; do not overwrite the existing candidate blindly.
3. Add emulator tests for owner save, private-field protection, public-only visibility, friends-only visibility, mutual-follow access, visibility revocation/stale-field removal, unauthorized projection forgery, and atomic rollback.
4. Run all existing core and profile tests, updating tests only where their assumptions demonstrably conflict with the supplied source/client contract.
5. Keep this branch preview-only. No Firebase rules deployment, production data change, merge, or production release without explicit approval.


## Follow schema reconciliation — verified from current client pages

The earlier follow-schema blocker is now resolved from the review-branch client code:

- `member.html` follower/following counts query `follows` by `targetId` + `targetType == "user"` and by `followerId` + `targetType == "user"`.
- `member-connections.html` computes mutual friends by intersecting follower IDs and following IDs from those same fields.
- `public-member.html` looks up follow documents using IDs `{viewerUid}_user_{targetUid}` and the reverse ID `{targetUid}_user_{viewerUid}`; it also reads `friendsProfiles/{targetUid}` for the mutual-friend profile view.
- The existing supplied rules instead use `followingId` and `{followerUid}__{followingUid}`. That is a confirmed client/rules mismatch, not a guess.

**Required candidate change:** update the follow rules to the verified client contract: document ID `{followerId}_user_{targetId}`; fields `followerId,targetId,targetType,createdAt`; require `targetType == "user"`, distinct non-empty UIDs, and authenticated creator equals `followerId`. Reads should remain limited to the two participants. Deletes should remain limited to the follower. Do not allow client updates.

**Mutual-friend check:** the viewer must have a follow document to the profile owner and the owner must have a follow document to the viewer, using the exact verified IDs. Friends projection read must additionally require activeMember() and a valid mutual-follow relationship. The current public-member client checks both follow documents before reading the friends projection.

No executable security rules have been deployed or promoted yet. This is a source/client compatibility finding only.


## Additional save-path audit — 2026-12-25

The current `member.html` contains two profile persistence paths:

- The main “Save Changes” handler `saveAll()` first calls `updateDoc(users/{uid})`, reads the private document back, then calls `syncPublicProfile()`.
- The inline detail editor calls `save(changes)`, which also calls `updateDoc(users/{uid})` first and then calls `syncPublicProfile()`.
- `syncPublicProfile()` performs two separate `setDoc(...,{merge:true})` writes: one to `publicProfiles/{uid}`, then one to `friendsProfiles/{uid}`.

Therefore, both save paths share the same non-atomic three-document consistency problem. Fixing only the main Save Changes button would leave inline detail edits vulnerable. The eventual client correction must route both paths through one shared atomic persistence function, or remove the inline save path and require the unified form save.

The current module imports Firestore `setDoc/updateDoc` but not `writeBatch`; the import must be updated if the batch approach is chosen. No client code has been changed in this audit step.


## Atomic client persistence implemented — 2026-12-25

Review-branch commit `61faf96aa4fddd31a782b83225272c444d5402cb` changes `member.html`:

- Adds Firestore `writeBatch` to the module imports.
- Replaces the shared `save(changes)` implementation with a single batch containing the private `users/{uid}`, public `publicProfiles/{uid}`, and friends `friendsProfiles/{uid}` writes.
- The main Save Changes handler now calls this shared save function rather than updating the private user record independently.
- Inline bio, personal-detail, profile-photo, cover-photo and gallery save paths already use `save(changes)`, so they now use the same batch.
- After commit, the client reads all three documents back and checks that each exists. If the batch fails, it restores the prior in-memory profile state and surfaces the error.

This replaces the earlier separate-write behavior described above. The earlier audit remains as historical context only.

**Important remaining blocker:** this client change is not yet proven compatible with the owner's supplied Firestore rules. The current rules explicitly lacked the required `registrationDetails` and `profileVisibility` user update fields and had no `friendsProfiles` rule. The three-write batch will be rejected until a reviewed candidate ruleset permits the intended writes and enforces the private/public/friends projection boundaries. Do not deploy the rules or treat this feature as ready for live use yet.

**Validation status:** source was re-fetched from the review branch after the commit; the shared save function, import, and main handler were verified in the returned file. Emulator and browser tests have not been run in this step. The package scripts show emulator suites for core access and profile details, but they currently point at the existing candidate rules file, which has a known hard-coded admin UID and must not be treated as the owner's rules baseline.


## Follow-up profile write-path audit — 2026-12-25

Review-branch commit `19b71c4292df93fa822f8ce0bdafa01e7f07e298` updates `member.html` after auditing the remaining profile persistence paths:

- `syncPublicProfile()` no longer writes the public and friends projection documents separately with independent `setDoc` calls. It now delegates to the shared `save({})` function, so the three profile records are written in the same Firestore batch.
- The shared save path now distinguishes batch-commit failure from read-back verification failure. A failed batch restores the previous in-memory state. If the atomic batch commits but a subsequent read-back is temporarily unavailable, the client keeps the committed profile state and tells the member to refresh rather than incorrectly reverting the UI.
- Re-fetched `member.html` and confirmed the shared batch, the sync delegation, the commit/read-back separation, and profile-photo, cover-photo and gallery save calls routed through `save(changes)`.

**Still not release-ready:** Firestore rules must be reconciled against the exact original rules supplied by the owner; the existing repository candidate rules are not a safe substitute. No Firestore rules were deployed. Emulator tests and real browser/device tests remain outstanding, and the review PR remains unmerged with production unchanged.


## Firestore profile-rules compatibility audit — 2026-12-25

The profile client contract and the repository's existing `firestore.rules.candidate` were inspected, but the candidate is **not** the owner's original rules and must not be deployed or treated as authoritative. It contains a hard-coded admin UID (`XWHEYBX7B0TMLIAC2UPhghngLZH3`).

The owner-pasted original rules (conversation on 2026-12-25) and current client writes have these known incompatibilities:

| Area | Original owner rules / current client contract | Required review |
|---|---|---|
| `users/{uid}` | Original update allowlist does not include `registrationDetails` or `profileVisibility`; client writes both in the private user document. | Extend only the owner update validation, with field-level shape and enum checks; preserve immutable identity/status fields and all unrelated rules. |
| `publicProfiles/{uid}` | Original allowlist uses `uid`, `photoURL`, and a small set of fields. Client writes `userId`, `username`, `profilePhoto`, `coverPhoto`, `photos`, `bio`, and visibility-filtered details. | Reconcile exact field names and validate only the safe public projection. Keep DOB and residential address out of this document. |
| `friendsProfiles/{uid}` | No corresponding match existed in the owner-pasted original rules. Client writes a friends-only projection and reads it only after mutual-follow checks. | Add a narrowly scoped owner-write / mutual-friend-read rule, including a strict allowlist and no list access. |
| `follows/{followId}` | Original rules use `followerId`, `followingId`, and `follower__following` IDs. Client uses `followerId`, `targetId`, `targetType: 'user'`, and `follower_user_target` IDs. | Align validation and mutual-follow checks with the actual client schema; do not weaken access to arbitrary follow targets. |

The candidate rules' profile blocks demonstrate a possible shape, but they cannot be copied wholesale: the file has a hard-coded admin identity and contains other app-wide rule decisions not approved against the owner's baseline. The existing profile emulator test imports that candidate, so a passing test would not establish compatibility with the owner's actual rules.

**Decision:** no rules file was changed and no rules were deployed. The exact complete owner-pasted rules must be used as the source document for a minimal patch. Personal-context retrieval confirmed that the complete rules were pasted in the prior conversation, but did not recover the verbatim source text in this turn. The client-side audit is complete; rules reconciliation and all emulator/browser tests remain pending.


## Owner's exact rules received and minimal patch drafted — 2026-12-25

The owner pasted the complete Firestore ruleset again in the current conversation. A separate review-only patch fragment was committed as `FIRESTORE-OWNER-PROFILE-RULES-PATCH.md` (commit `7a5b01b35161084455b33bec919da00b5c5813f1`). It does not replace the original rules and is not a deployable full rules file.

The fragment contains targeted replacement/addition blocks for:
- private `users/{uid}` profile updates and nested registration/privacy shape checks;
- the actual public profile projection fields written by the current editor;
- friends-only projection reads gated by mutual follows;
- the client-confirmed follow schema (`followerId,targetId,targetType`, ID `follower_user_target`);
- username reservations written by `ensureMemberUsername()`.

Unrelated user-supplied rules are intentionally not rewritten. No Firebase rules have been deployed.

### Additional blockers identified while preparing the patch

- The current member profile's username transaction also writes `usernames/{username}`; the supplied rules had no match for this collection, so the default deny blocks username setup. The patch adds a narrowly owner-bound reservation rule.
- The username reservation regex in the patch must be checked against the exact `usernameBase()` / editor validator before use.
- The supplied `users/{uid}` create rule and the member page's fallback creation payload appear inconsistent. This path must be checked against the actual onboarding flow; do not widen user creation rules just to make the fallback succeed.
- The public/friends projections are currently filtered in client code. The patch blocks sensitive field names, but does not yet enforce every projected value against the private document using `getAfter()`. Stronger projection-equality enforcement and tests remain a release gate.
- The supplied follow rules use a different schema from the client. Existing follow records require a migration decision before replacing those rules.

### Current status

The patch is a review document only. The emulator suites have not yet validated it against the exact owner rules, and no real browser/device save test has been completed. Production and Firebase rules remain unchanged. Next work is to reconcile username and onboarding assumptions, assemble a complete review-only rules file from the owner baseline, and run emulator tests against that exact file.


## Follow-up audit: username format and fallback account creation

- Audited the actual `member.html` username validator: it accepts 3–20 lowercase letters, digits, and underscores only (`^[a-z0-9][a-z0-9_]{2,19}$`). The username reservation rule in the patch was corrected to the same underscore-only format and now requires `createdAt == request.time` for server timestamps. This remains review-only.
- Found a separate direct incompatibility in the member page's missing-user fallback: it previously attempted to create `users/{uid}` with an unapproved `role` field and without the required `status: 'active'`. Updated that fallback to write only the fields permitted by the owner's original create allowlist: `uid, email, displayName, status, createdAt, lastSeen`. Review-branch commit: `36f5f4ee8f79cb585117aa84acb76921e9cc76f5`.
- Username rule correction committed in `FIRESTORE-OWNER-PROFILE-RULES-PATCH.md`: `18d65e615243e1aa1a9fc49d74396a0999692ae4`.

### Still not validated

- No emulator test has yet run against a complete file assembled from the exact owner-supplied rules plus this patch.
- No full rules file has been assembled or deployed. Do not deploy the patch fragment.
- Follow migration remains unresolved: current client expects `targetId` and IDs `follower_user_target`, whereas owner baseline expects `followingId` and `follower__following`.
- The owner rules create a new `users/{uid}` document only with `status: 'active'`; existing registration/onboarding flows must be audited to ensure their initial create payload matches this exact allowlist before release.


## Registration transaction audit — 2026-12-25

The sign-up page's actual `saveUserProfile()` transaction was inspected. It writes `uid,email,displayName,authMethod,registrationCompleted,registrationDetails,profileVisibility,phoneNumber,createdAt,updatedAt`, plus the username reservation and public profile. The original owner rules rejected several of these fields and required `status: 'active'`, which the original sign-up client did not set.

Changes on the review branch:
- `account.html` now creates new user documents with `status: 'active'` instead of assigning a client-writable `role: 'customer'`. Commit: `89f577be2d459a91457b6f110f33e15bb3750f2b`.
- The review rules fragment now allows the actual registration fields with type/enum checks, validates the authenticated email, retains the private nested DOB/address fields only in `users/{uid}`, and requires server timestamps on creation.
- Follow reads in the review fragment now allow active members to read the minimal public relationship documents, because current profile pages query follower/following lists and counts for other members. This exposes the social follow graph to signed-in members; it does not expose private profile fields. This is an intentional behavior/security choice to support current profile UI.
- The client and review rules use the same follow schema and document IDs.

Remaining:
- Assemble a complete rules file using the exact owner baseline and reviewed fragments; test in Firestore Emulator.
- Audit all other user-creation entry points and ensure they use the same schema.
- Existing follow document migration is still needed if legacy records use `followingId` and double-underscore IDs.
- No rules deployed and no production data changed.


## 2026-12-25 follow-up: exact baseline recovered

The project owner pasted the complete original Firestore rules again in the conversation. This resolves the missing-source blocker. The next implementation step is to assemble a complete review-only rules file from that exact baseline and apply only the profile, registration, username, follow-schema, and friends-profile changes described above. The unrelated original match blocks must remain unchanged.

Additional audit findings:
- The current registration and profile emulator tests still import `firestore.rules.candidate`, which is a different ruleset. Their fixtures also use the legacy `role: "customer"` field and older top-level registration schema. They do not validate the owner-supplied rules or the current client contract.
- `firebase.emulator.json` also points at `firestore.rules.candidate`. It must be changed only after the complete owner-baseline review file is assembled.
- The username reservation rule's regex has been corrected in the review patch to match the client validator exactly: `^[a-z0-9][a-z0-9_]{2,19}$`. The previous patch allowed a leading underscore.
- The current owner baseline's follows block uses `followingId` and `follower__following`; the current review-branch client uses `targetId`, `targetType: "user"`, and `follower_user_target`. A compatibility or migration decision is still required before friends-only reads can be safely enabled. No migration has been run.
- Emulator tests have not yet been run against the recovered owner baseline. No Firebase rules have been deployed.


## 2026-12-25 follow-up checkpoint: emulator wiring audit

- Rechecked `package.json` and `firebase.emulator.json` on the review branch.
- All three Firestore test files still read `firestore.rules.candidate`; the emulator config also points to that candidate. That candidate is not the owner-supplied baseline and contains a hard-coded admin UID.
- The repository has no standalone `firestore.rules` file containing the owner's complete supplied rules.
- Do not run or report these current Firestore tests as validation of the owner rules. Do not repoint the emulator to a missing file.
- The username reservation fragment is now syntactically complete and uses the client-compatible 3–20 character expression: `^[a-z0-9][a-z0-9_]{2,19}$`.
- The patch fragment remains non-deployable. The next engineering gate is to create a complete `firestore.rules.owner-review` from the exact owner baseline plus the narrowly scoped profile/registration changes, then update all test imports and emulator config together. Only after that should the emulator suite run.
- No Firebase rules were deployed and no production data was changed.
