# GBD personal-profile Firestore rules review patch

Status: REVIEW ONLY. This is an implementation note for the isolated `review/education-autocomplete-only` branch. It is not deployed to Firebase and must not replace the complete production rules file.

## Confirmed mismatch from member.html

The current profile code writes:
- `users/{uid}`: `registrationDetails`, `profileVisibility`, `updatedAt` (and existing displayName/bio fields).
- `publicProfiles/{uid}`: `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `photos`, `bio`, public-filtered detail fields, deletion of legacy private fields, and `updatedAt`.
- `friendsProfiles/{uid}`: `userId`, friends-filtered detail fields, deletion of `residentialAddress`, and `updatedAt`.

The rules pasted by the project owner currently reject the new user fields, expect `uid` rather than `userId` in publicProfiles, do not allow the profile media/detail fields, and have no friendsProfiles match.

## Candidate rule blocks

Merge these blocks into the matching locations in the isolated test project's complete ruleset. Preserve every other existing match block and the final deny-all rule. Do not publish until the full combined ruleset passes emulator tests and a real preview test.

### 1. users/{uid}

Extend the existing create allowlist to include `registrationDetails` and `profileVisibility`. Extend the update allowlist with `registrationDetails`, `profileVisibility`, and `updatedAt`.

For updates, keep the existing owner and active-member checks and add validation:

```javascript
function validProfileDetails(data) {
  return
    (!('registrationDetails' in data) ||
      (data.registrationDetails is map &&
       data.registrationDetails.keys().hasOnly([
         'dateOfBirth','gender','residentialAddress','primarySchool',
         'secondarySchool','university','profession',
         'professionalQualification','country','city','company',
         'position','hometown','website','relationshipStatus',
         'religion','hobbies','interests','languages','lifeEvents',
         'customDetails'
       ]))) &&
    (!('profileVisibility' in data) ||
      (data.profileVisibility is map &&
       data.profileVisibility.keys().hasOnly([
         'age','gender','primarySchool','secondarySchool','university',
         'profession','professionalQualification','country','city',
         'company','position','hometown','website','relationshipStatus',
         'religion','hobbies','interests','languages','lifeEvents',
         'customDetails'
       ])));
}
```

The update rule must still require `request.resource.data.uid == resource.data.uid` and owner(uid). The changed-key allowlist should be:
`displayName, photoURL, country, bio, showOnlineStatus, lastSeen, registrationDetails, profileVisibility, updatedAt`.
Require `validProfileDetails(request.resource.data)`. Keep user-document reads owner/admin only; never grant public reads to users.

### 2. publicProfiles/{uid}

The profile client uses `userId` (not `uid`). Owner-only create/update. Public reads should remain available only to active signed-in members unless the product's public directory explicitly requires unauthenticated reads.

Allowed keys written by the current client:
`userId, username, displayName, profilePhoto, coverPhoto, photos, bio, gender, age, primarySchool, secondarySchool, university, profession, professionalQualification, country, city, company, position, hometown, website, relationshipStatus, religion, hobbies, interests, languages, lifeEvents, customDetails, updatedAt`.

Require `request.resource.data.userId == uid`; on update require the userId remains unchanged. Validate photos as a list of at most 10 approved Cloudinary image URLs. Do not allow `dateOfBirth`, `residentialAddress`, or `address` as stored public fields. Owner may only write already-filtered public values; the client must not send private values to this collection.

### 3. friendsProfiles/{uid}

Add a dedicated match. The owner can create/update their own filtered friends view. A viewer can read it only when both follow documents exist:
- `follows/{uid}__{request.auth.uid}` with `followerId == uid` and `followingId == request.auth.uid`
- `follows/{request.auth.uid}__{uid}` with `followerId == request.auth.uid` and `followingId == uid`

The owner can read their own document. Require `request.resource.data.userId == uid` and preserve that ID on update. The client must never write full DOB or residential address to this collection; the current client writes only a derived age and friends-filtered fields.

### 4. Privacy requirements

- `users/{uid}` remains readable only by its owner/admin.
- Full date of birth and residential address remain only in the owner's private `registrationDetails`.
- Public profile receives only fields whose visibility is exactly `public`.
- Friends profile receives only fields whose visibility is exactly `friends`.
- Age is derived from DOB; full DOB is never copied to public/friends profile documents.
- Never use a blanket authenticated write rule or loosen the final deny-all rule.

## Required verification before any publication

1. Compile the complete merged rules in the Firebase Emulator.
2. Test owner update of profile details and privacy settings: allowed.
3. Test another member updating/reading a private user document: denied.
4. Test public profile read by an active member: allowed; owner-only write: allowed; non-owner write: denied.
5. Test friends profile read without mutual follow: denied; with mutual follow: allowed; owner write: allowed.
6. Confirm full DOB/address never appear in publicProfiles or friendsProfiles.
7. Test save, refresh, logout, and re-login on the isolated preview using a test account.
8. Only after all checks pass, request explicit approval before publishing rules to the isolated test project. Production remains untouched unless separately approved.


## Superseding implementation corrections (verified against the existing rules proposal and current member.html)

This section supersedes any conflicting example above.

1. The complete owner-supplied Firestore rules source is not present as a safe executable file in the repository. The existing `firestore.rules.candidate` is a different candidate with a hardcoded administrator UID. It must not be used as the source for the test project's live rules or as proof that the owner's rules compile.
2. The current editor's `registrationDetails` schema is broader than the earlier nine-field registration schema. It includes `dateOfBirth`, `gender`, `residentialAddress`, `primarySchool`, `secondarySchool`, `university`, `profession`, `professionalQualification`, `country`, `city`, `company`, `position`, `hometown`, `website`, `relationshipStatus`, `religion`, `hobbies`, `interests`, `languages`, `lifeEvents`, and `customDetails`. The visibility map includes `age`, the corresponding supported detail keys, and indexed custom-detail visibility.
3. The current public projection includes `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `photos`, `bio`, `updatedAt`, and the public-filtered fields returned by `publicPersonalDetails()`. It explicitly deletes legacy sensitive keys `address`, `residentialAddress`, `dateOfBirth`, and legacy `school`.
4. The current friends projection includes `userId`, the friends-filtered fields returned by `friendsPersonalDetails()`, deletes `residentialAddress`, and writes `updatedAt`. Full DOB and residential address must never be projected.
5. The authoritative follow relationship schema documented in the full rules proposal uses document IDs `{followerUid}_user_{targetUid}`, with fields `followerId`, `targetId`, and `targetType == 'user'`. Mutual-follow checks must validate both directional documents and their fields. Do not use the alternative `__` IDs or `followingId` field shown in the earlier illustrative block.
6. The earlier illustrative helper with the exact nine-field registration schema is not suitable for the current member profile editor. Do not copy it as the final rule validator.

## Verified next-step gate

The next safe implementation action is to recover the complete, exact owner-supplied rules into a review-only source file. Only then can the full candidate be derived without losing business, feed, messaging, calls, reporting, username, and admin permissions. Until then, no executable replacement ruleset can be honestly described as complete or tested.

The current `saveAll()` client path writes the private user document first, reads it back, then synchronizes the public and friends projections in separate writes. This is not atomic. A later implementation must either convert this flow to a validated batch/transaction compatible with the rules' `getAfter()` checks, or deliberately design and test a safe staged projection strategy. Do not assume the current multi-write flow is atomic.


## Exact projection field inventory from current member.html

The verified `publicPersonalDetails()` projection contains:
`gender, age, primarySchool, secondarySchool, university, profession, professionalQualification, country, city, company, position, hometown, website, relationshipStatus, religion, hobbies, interests, languages, lifeEvents, customDetails`.
Each scalar is either the source value when its matching visibility is `public`, or null. Custom details are reduced to `{label,value}` pairs only when their indexed visibility is `public`.

The verified `friendsPersonalDetails()` projection contains the same fields, but includes values only when their matching visibility is `friends`; custom details are reduced to `{label,value}` pairs only when their indexed visibility is `friends`.

The verified `syncPublicProfile()` then merges:
- Public document: `userId, username, displayName, profilePhoto, coverPhoto, photos, bio`, the public projection above, deletion transforms for `address, residentialAddress, dateOfBirth, school`, and `updatedAt`.
- Friends document: `userId`, the friends projection above, a deletion transform for `residentialAddress`, and `updatedAt`.

This sync currently executes three independent Firestore writes in sequence from the complete editor path: (1) update the private `users/{uid}` document, (2) merge `publicProfiles/{uid}`, and (3) merge `friendsProfiles/{uid}`. A successful private save can therefore coexist with a failed or stale projection. The UI already reports this distinction, but the data consistency problem remains open.

**Required correction before release:** implement and test a single atomic batch for the private document plus both projections, with rules validating each projection against `getAfter(users/{uid})` and its visibility map. Ensure stale fields are deleted when visibility changes away from public/friends. Do not mark the full profile save complete until the batch commits and a read-back confirms the saved private profile and both projections.
