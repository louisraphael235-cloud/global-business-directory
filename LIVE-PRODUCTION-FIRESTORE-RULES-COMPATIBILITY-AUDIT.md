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
