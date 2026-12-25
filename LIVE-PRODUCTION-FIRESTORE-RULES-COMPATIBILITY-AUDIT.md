# Live production Firestore rules — compatibility audit

Status: review-only analysis. This document records a comparison between the live production rules pasted by the owner on 2026-12-25 and the current review-branch profile client. It does not replace either ruleset. No production rules or Firebase data were changed.

## Confirmed client/rules mismatches

Source inspected: `member.html` on `review/education-autocomplete-only`, blob SHA `818cec7bd3657138953be4b0cc0b56b8e627bae9`.

1. **New-user fallback creation is rejected by the live `users/{userId}` create rule.**
   - The client fallback creates `uid,email,displayName,status,createdAt,lastSeen`.
   - The live create rule requires `role == 'customer'` and only allows `uid,email,displayName,phoneNumber,authMethod,role,createdAt,updatedAt`.
   - The fallback therefore omits required `role`, includes disallowed `status,lastSeen`, and does not include required `updatedAt`.
   - The separate registration flow must also be checked against the same exact create allowlist before any release.

2. **Profile detail saves are rejected by the live `users/{userId}` update allowlist.**
   - The current client saves `registrationDetails` and `profileVisibility` to the private user document.
   - The live update rule does not permit either field in `affectedKeys()`.
   - It also does not permit all profile fields currently written by the client, including `profilePhoto`, `coverPhoto`, and `photos`.

3. **The live `publicProfiles/{userId}` allowlist is too narrow for the current profile client.**
   - The client writes `username, displayName, profilePhoto, coverPhoto, photos, bio, updatedAt`, plus visibility-filtered personal-detail fields such as `gender, age, primarySchool, secondarySchool, university, profession, professionalQualification, country, city, company, position, hometown, website, relationshipStatus, religion, hobbies, interests, languages, lifeEvents,` and `customDetails`.
   - The live public-profile rule allows only `userId, displayName, profilePhoto, coverPhoto, bio, updatedAt, username,` and `discoverable`.
   - Any batch containing extra projection fields will fail as a whole.

4. **The current profile save batch also writes `friendsProfiles/{uid}`, but the live rules contain no matching block.**
   - The final catch-all deny therefore rejects this write.
   - The current `save()` function batches writes to `users`, `publicProfiles`, and `friendsProfiles`; one denied write rejects the entire batch, explaining why the Save action can fail even if one document's rules are otherwise permissive.

5. **The current profile setup path needs a coordinated rules/client test.**
   - The live rules do include a `usernames/{username}` reservation rule and its public-profile username check uses `get()`.
   - The current client performs username reservation and public-profile writes in a transaction; test the transaction and `getAfter()` relationship in the emulator before release.

## Compatibility that appears aligned

- The current review-branch follow queries use `followerId`, `targetId`, and `targetType: 'user'`; the live `follows` rule accepts that schema and the `{follower}_user_{target}` document ID.
- Do not change the follow schema based on the older testing-rules analysis without checking actual production data and current production clients.

## Required safe next steps

1. Preserve the exact live rules as a read-only baseline; do not publish edits.
2. Build a separate review rules file from the exact live rules, then make the smallest required changes for the current profile client.
3. Add emulator tests for account creation, profile save batch, public/friends visibility, username reservation, follow/unfollow, and unaffected business/feed/messaging/call permissions.
4. Run tests against that exact review rules file. The existing test configuration must not be treated as validating the live baseline until it is explicitly pointed to the new review file.
5. Only after successful tests and owner approval should a production deployment be considered.

## Not yet verified

- The live production account-registration flow's exact payload was not fully re-audited in this pass.
- The production database's existing document shapes and follow data have not been inspected.
- No emulator or browser tests were run in this pass.
- No production rules were edited, published, or deployed.


## Additional registration-flow findings

Source inspected: `account.html` on the same review branch.

6. **The actual registration transaction also conflicts with the live `users/{userId}` create rule.**
   - `saveUserProfile()` writes `uid,email,displayName,status,createdAt,updatedAt`, plus `authMethod`, `phoneNumber`, `registrationCompleted`, `registrationDetails`, and `profileVisibility` depending on the sign-up path.
   - The live create rule requires `role == 'customer'`, does not allow `status`, `registrationCompleted`, `registrationDetails`, or `profileVisibility`, and does not allow `updatedAt` in its create allowlist.
   - The current sign-up flow does not add the required `role` field.
   - This affects email, Google, and phone onboarding paths, not just the member-page fallback.

7. **The live user update rule also blocks onboarding completion.**
   - The registration flow updates `registrationDetails`, `profileVisibility`, and `registrationCompleted`.
   - None of those fields are in the live update allowlist.
   - Consequently, even if an initial account document already exists, the onboarding completion transaction is denied.

8. **Username transaction shape is consistent in principle, but still requires emulator proof.**
   - `account.html` creates a `usernames/{username}` record with `userId`, `username`, and `createdAt: serverTimestamp()`.
   - It also writes the matching `publicProfiles/{uid}` document in the same transaction.
   - The live username rule's `getAfter(publicProfiles/{uid})` check is designed for that atomic relationship. The transaction must be tested with the actual account flow and Firestore rules emulator.

## Release-blocking conclusion

The mismatch is broader than the profile Save button: the live production rules as pasted do not permit the current review-branch registration/onboarding payloads. A rules-only fix is not automatically safe because changing the allowed user fields affects account security and data exposure. The review implementation must explicitly validate field types, sizes, allowed values, owner identity, immutable identity fields, and privacy projection behavior. Test email, Google, and phone registration separately.

The earlier four-item audit remains valid; this section adds the registration transaction and onboarding completion findings. No code or Firebase rules were changed by this audit update.


## Isolated profile-contract CI result — 2026-12-25

- GitHub Actions workflow: **Review profile contract emulator**.
- Corrected push commit: `8b593ff04725c3cca1e2c9a2fc58bc37c567114a`.
- Workflow run: `51788687415`, run number 8; conclusion: **success**.
- Job: **Isolated Firestore profile contract**; all job steps completed successfully, including the nine-case emulator test command.
- Scope limitation: this workflow runs against `firestore.rules.review-fixture`, an isolated test fixture explicitly documented as not being an exact copy of the live production rules. It validates the fixture's profile contract and the atomic-batch test behavior only. It does not validate production rules, registration provider payloads, or unaffected production collections.
- The negative atomic-batch test was corrected to inspect rollback state with the emulator's security-rules-disabled test context after the expected permission denial. This changes test inspection only; it does not weaken the fixture rules.

## Updated checkpoint and next gate

The isolated fixture test suite is now green. The next required engineering step is to capture the complete live rules text into a review-only baseline and derive a separate candidate from that exact baseline. The current isolated fixture must not be promoted or relabelled as the live rules. After the exact baseline is captured, point emulator configuration at the derived candidate and test registration, profile save, username reservation, follow operations, and regression permissions. No production deployment is authorized by this CI result.


## Exact live-rules source received — 2026-12-25

The owner has now pasted the complete live-production ruleset again in this conversation. This is the authoritative source for the next review-only baseline capture. It is distinct from both `firestore.rules.candidate` and `firestore.rules.review-fixture`. Neither existing file is to be relabelled as the production baseline.

### Additional source-level observations to include in the review

- The live `users/{userId}` create allowlist is intentionally narrow and requires `uid`, `role == 'customer'`, and `createdAt == request.time`; the current account creation payloads do not meet that contract.
- The live `users/{userId}` update allowlist does not include `registrationDetails`, `profileVisibility`, or `registrationCompleted`. These are required by the current registration/profile workflow, so registration completion and profile detail saves cannot work until the client and a reviewed rules design agree on a safe schema.
- The live `publicProfiles/{userId}` allowlist excludes the education/work/personal-detail projection fields currently written by the profile client. It also has no matching `friendsProfiles/{userId}` rule, so the existing three-document save batch is denied by the default-deny rule.
- The live public-profile rule requires `profilePhoto` and `coverPhoto` to be strings. Any client payload omitting either field or sending null will fail create/update.
- The live public-profile rule validates the username by reading the corresponding `usernames/{username}` document. The account flow's atomic username reservation plus profile write must be tested with the exact production rules to confirm the `get()` and username `getAfter()` relationship.
- The live follow rule permits create/delete only in the documented owner-bound shape; update is denied. Regression tests must use the exact document ID format and ensure users cannot follow themselves or non-approved businesses.
- The live rules include separate business, feed, comments/reposts, conversations/messages, calls/signaling, reports, account controls, announcements, and admin activity permissions. The remediation must preserve these permissions unless a separately reviewed finding justifies a change.

### Current gate

The complete source is now available in the conversation, but no faithful baseline file has yet been committed and no emulator test has yet been run against the exact live rules. The existing green CI result remains limited to the isolated fixture. Next: create a distinctly named review-only baseline from the just-pasted source, point a separate emulator config at it, and build a test matrix for registration, profile save/privacy projections, usernames, follows, and unaffected feature permissions. No production deployment is authorized.


## Follow-up source-code inspection — 2026-12-25

Files re-read on `review/education-autocomplete-only`:
- `member.html`, blob SHA `818cec7bd3657138953be4b0cc0b56b8e627bae9`.
- `account.html`, blob SHA `4fff569c4acf5e08e9db83f246fb746f04d3c526`.

### Confirmed implementation details

1. The member-page `save(changes)` function constructs a single atomic batch with three writes: merged `users/{uid}`, merged `publicProfiles/{uid}`, and merged `friendsProfiles/{uid}`. A denial on any one write rejects the complete batch. Under the pasted live rules, the friends-profile write is denied by default, and the user/public-profile writes also conflict with their allowlists for the profile fields being saved.
2. The public projection builder includes `photos` and privacy-filtered detail keys (including education and work fields). The live public-profile allowlist does not permit those fields. The current code also writes cleanup sentinels for legacy `address`, `residentialAddress`, `dateOfBirth`, and `school`; those deletions need explicit testing against the affected-key allowlist and existing document shapes.
3. The member-page `ensureMemberUsername()` transaction writes a public profile with `userId, username, displayName, profilePhoto, coverPhoto, photos, bio,` and `updatedAt`. The live public-profile rule rejects `photos` because it is not in the allowlist. Therefore username initialization can fail before the user reaches the profile editing flow, even though the username reservation document itself follows the intended three-field schema.
4. The member-page `changeMemberUsername()` transaction reads the public profile and username documents, then writes the username reservation and merges `username, updatedAt` into the public profile. This path should be tested separately from initial username creation, including the old-username deletion behavior.
5. The account page's `saveUserProfile()` uses a transaction that reads the private user and public profile, reserves a username, and writes the public profile. Registration invokes it first with `authMethod` and `registrationCompleted: false`, then again with `registrationDetails`, `profileVisibility`, and `registrationCompleted: true`. The actual live create/update allowlists reject these payload shapes as already described above.
6. The member-page fallback for a missing user document attempts to create `uid,email,displayName,status,createdAt,lastSeen`; the live create rule rejects that payload. This fallback must not be used as an alternate account-creation route.

### Test design additions

The exact-live-rules emulator suite must test:
- New account creation with each provider payload (email, Google, phone) and the pending-to-complete onboarding sequence.
- Existing-account onboarding update and profile detail save.
- The complete three-document member save batch, with each write tested independently to identify every denied path.
- First-time username creation, username change, and stale/occupied username cases.
- Existing public profile documents that contain legacy fields targeted for deletion.
- Privacy projections: only explicitly public values in the public document, friends-only values in the friends document, and DOB/residential address remaining private.
- Regression permissions for approved/pending businesses, post create/edit/like/save, comments/reposts, follows, conversation/messages, calls/signaling, reports, account controls, announcements, and admin activity.

No application code, rules file, Firebase project, or production data was changed in this follow-up inspection.
