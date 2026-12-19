# Firestore rules correction proposal (review only)

**Status:** exact deployed rules text supplied by the project owner; this document records the proposed narrow changes.  
**Production impact:** none. No Firebase rules have been published.  
**Deployment boundary:** keep the rules file out of Firebase deployment configuration until emulator tests and owner approval are complete.

## Source received

The complete Firestore rules text was supplied in chat. It includes account controls, businesses, users, public profiles, usernames, reviews, favorites, support reports, posts, follows, conversations, messages, reports, calls/signaling, directory categories, announcements, admin activity, and a default deny. Preserve all of those match blocks and existing restrictions when preparing the complete corrected file. Do not reconstruct or replace unrelated policies.

## Finding 1 — mark-unread is denied

The supplied `validUnreadCountsChange()` already accepts:
- an increment of exactly one for the other participant;
- a change to the signed-in user's own count to zero; and
- the signed-in user's own 0-to-1 transition.

The 0-to-1 branch is already present in the owner-supplied source. **Do not add another branch.** Keep the helper unchanged unless emulator tests using the actual client reveal a different unread-count mutation that needs authorization.

## Finding 2 — missed-call history is denied by the normal message allowlist

The review-branch writer creates the following exact event shape in a batch with the conversation preview update:

- Required ordinary fields: `senderId`, `senderName`, `text`, `createdAt`
- Event fields: `callEvent`, `callAudienceUid`, `callDirection`, `callPeerName`, `callType`, `callStatus`, `callId`

The ordinary message rule's `hasOnly(...)` correctly rejects these extra fields. Do **not** weaken that allowlist. Add a separate event alternative to `allow create` for messages.

### Dedicated event validation requirements

The new alternative should:

1. Require `isConversationMember()` and an existing parent conversation with exactly two participants.
2. Require the event document's keys to be exactly the 11 fields listed above.
3. Require `senderId == request.auth.uid` and `callAudienceUid == request.auth.uid`.
4. Require `callEvent == true`, `callStatus == 'missed'`, direction in `['caller','callee']`, and type in `['voice','video']`.
5. Validate sender name and peer name as strings of at most 100 characters, text as a non-empty string of at most 2,000 characters, call ID as a non-empty string, and `createdAt == request.time`.
6. Require the referenced `calls/{callId}` document to exist.
7. Require the call's `conversationId` to equal the parent conversation ID; caller and callee IDs to be the two parent participants; and the call's two-element participants list to contain both parent participants.
8. For `caller` direction, require the authenticated audience to equal `callerId` and `callPeerName == calleeName`. For `callee` direction, require the authenticated audience to equal `calleeId` and `callPeerName == callerName`.
9. Require the referenced call to be `status == 'ended'` and have no `acceptedAt` field. This rejects events for ringing calls and calls that were accepted and later ended.

The rules should use the referenced call document's actual fields for peer-name matching. Keep the existing normal-message create validation intact as a separate OR alternative.

### Important residual behavior to resolve before release

The supplied calls update rule permits either participant to change a ringing call to `ended`. The current client listener interprets any ended call without `acceptedAt` as missed for both participants. Consequently, a participant who cancels a ringing call quickly may cause the other participant's client to record a missed-call event even if it was not genuinely unanswered. The event rule above validates identity, conversation, call type, and terminal state, but cannot prove the call rang long enough or distinguish cancellation from timeout. Do not claim this distinction is solved. A follow-up should make call outcomes explicit (for example, a distinct missed state written only after a defined ringing timeout) and update both client logic and rules together.

## Atomicity and batch compatibility

The current review-branch `recordMissedCallInDM()` writes the event message and conversation preview/timestamp in one Firestore write batch. The event rule must authorize the message create, and the existing conversation update rule must authorize the preview update. Both operations then succeed or fail together. The event rule must not broaden conversation update permissions.

## Required emulator test matrix

- Own unread count: 0→1 allowed; 1→0 allowed; 0→2 denied; changing the other participant's count denied.
- Other participant unread increment by exactly one remains allowed; jumps by more than one denied.
- Normal text, image, audio, and forwarded message payloads still pass their existing contract; arbitrary extra fields remain denied.
- Caller and callee can each create only their own event copy for an ended, never-accepted call.
- Deny event for ringing call, accepted-then-ended call, unknown call ID, different conversation, mismatched participant list, spoofed sender, wrong audience, wrong direction, altered peer name, invalid type/status, oversized strings, and extra fields.
- Verify the event and conversation preview batch is atomic when either write is denied.
- Re-run conversation creation, receipts, savedBy, edits, delete-for-everyone, forwarding, typing, archive, mute, pin, wallpaper, call status transitions, and signaling tests to catch regressions.

## Release boundary

The complete rules text has been received, but no corrected full rules file has yet been published or wired into Firebase deployment configuration. The next implementation step is to create the complete corrected rules file and emulator tests on the isolated review branch, compile and run those tests, review the diff, and request explicit approval before any live Firebase rules publication.

## Registration profile fields — proposed private-first schema

The current `users/{userId}` create allowlist accepts only the base account fields, and its update allowlist does not include registration details. The `publicProfiles/{userId}` allowlist also rejects education, profession, location, and visibility fields. The registration UI must not be changed independently of these rules.

Use a private `registrationDetails` map in `users/{userId}` with exactly these fields:

- `dateOfBirth` (ISO date string, YYYY-MM-DD)
- `primarySchool`
- `secondarySchool`
- `university`
- `profession`
- `professionalQualification`
- `country`
- `city`
- `residentialAddress`

Use a matching `profileVisibility` map with values `public`, `private`, or `friends`. Default every field to `private`. **Enforce `dateOfBirth` and `residentialAddress` as `private` in Firestore rules at all times**; the UI must not offer public or friends-only choices for those two fields.

**Important access-control design:** do not put private or friends-only values in `publicProfiles`. A single `publicProfiles` document is readable by every active member under the current rules, so a `friends` label inside that document would not enforce friends-only access. Public fields can be projected to `publicProfiles`; friends-only fields must be stored separately in a dedicated `friendsProfiles/{userId}` document with a read rule that checks a mutual-follow relationship; private fields remain only in `users/{userId}`. The existing `follows/{followId}` key format is `followerUid + '_user_' + targetUid`, so a mutual-follow check must verify both directions. Do not implement friends-only visibility by merely hiding fields in browser JavaScript.

### Required rules changes (review only)

1. Extend the `users/{userId}` create allowlist to include `registrationDetails`, `profileVisibility`, and `registrationCompleted`.
2. Extend the update allowlist for those same fields, without relaxing immutable `uid`, `email`, `role`, or `createdAt` checks.
3. Validate `registrationDetails` as a map with only the nine exact keys above; validate text fields as strings with bounded lengths and dateOfBirth as a date-shaped string. Validate `profileVisibility` as a map with only those same keys and values in `['public','private','friends']`, and additionally require `dateOfBirth == 'private'` and `residentialAddress == 'private'`. Validate `registrationCompleted == true`.
4. Extend the existing preferences allowlist only for unrelated preference keys actually used by the settings page; do not place profile visibility in `preferences`.
5. Keep `publicProfiles` restricted to the current safe public fields plus only explicitly public profile projections. Never add `dateOfBirth` or `residentialAddress` to its allowlist.
6. Add `friendsProfiles/{userId}` rules for owner/admin writes and owner/admin/mutual-follow reads. Validate its fields against the same approved profile field list. A member must not be able to write a field that is not marked `friends` in their private `users/{userId}.profileVisibility`.
7. On every visibility change, update the public and friends projections atomically with the private source record, so a field cannot remain exposed in an old projection after being made private.
8. Do not block existing accounts. The onboarding gate must apply only when `registrationCompleted` is absent/false; preserve existing users and their existing public profile data.


### Client write contract — verified against `account.html`

The registration client now calls `saveUserProfile()` using one Firestore transaction. Rules and emulator tests must authorise this exact multi-document write; authorising only `users/{uid}` is insufficient.

For a new account, the transaction creates/updates:

1. `users/{uid}`: base account fields plus `authMethod`, `registrationCompleted: false` for the pending save, or `registrationCompleted: true` with both complete registration maps for Step 2. The detail map contains all nine schema keys; optional text inputs are saved as empty strings. Country and city are required by the client.
2. `publicProfiles/{uid}`: `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `bio`, and `updatedAt`. The client also issues delete transforms for legacy sensitive top-level fields (including DOB, address, education, profession, city, and country); these are cleanup operations, not public profile fields. Rules must allow safe deletion of any such legacy keys without allowing those values to be newly written or retained.
3. `usernames/{username}`: `userId`, `username`, and `createdAt` when no username already exists. Existing usernames are reused; no reservation document is created again.

The username reservation, private profile write, and public profile cleanup must commit or fail together. The username document must be bound to the authenticated owner and the matching handle. Do not weaken uniqueness or allow a member to reserve another member's handle.

All registration visibility values currently default to `private`; therefore the current Step 2 client does not publish education, profession, country, or city into either public or friends projections. Any future visibility editor must add its projection writes and corresponding tests before exposing those choices.

### Registration release tests

- A new email/password registration cannot enter Home until Step 2 is saved and `registrationCompleted` is true.
- New Google and phone registrations are sent through the same completion flow; existing Google/phone members continue directly to Home.
- Full DOB and residential address are always marked `private` and never appear in `publicProfiles` or `friendsProfiles`.
- Public fields appear only in `publicProfiles`; friends fields appear only in `friendsProfiles` and only mutual followers can read them; private fields remain readable only by the owner/admin.
- Changing public/friends visibility to private removes the old projection atomically.
- A user cannot write another user's profile, visibility map, or friends profile.
- Invalid field names, visibility values, oversized strings, malformed dates, and extra fields are denied.
- Existing sign-in, messages, calls, business profiles, account controls, and all current rules regression tests continue to pass.

**Release boundary:** this is a design addendum only. The deployed rules remain unchanged. The complete corrected rules must be assembled from the exact owner-supplied source, tested in the Firebase Emulator Suite, reviewed, and explicitly approved before publication.


## Registration rules patch — concrete review candidate

The following is the narrow rules-layer patch design to apply to the owner-supplied rules. It is intentionally kept as a patch specification alongside the original policy; it is not a replacement rules file and is not deployable by itself.

### A. Add these validation helpers beside the existing authentication helpers

```firestore
function validRegistrationDetails(details) {
  return details is map
    && details.keys().hasOnly([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && details.keys().hasAll([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && details.dateOfBirth is string
    && details.dateOfBirth.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    && details.primarySchool is string && details.primarySchool.size() <= 150
    && details.secondarySchool is string && details.secondarySchool.size() <= 150
    && details.university is string && details.university.size() <= 150
    && details.profession is string && details.profession.size() <= 120
    && details.professionalQualification is string
    && details.professionalQualification.size() <= 150
    && details.country is string && details.country.size() <= 100
    && details.city is string && details.city.size() <= 100
    && details.residentialAddress is string
    && details.residentialAddress.size() <= 300;
}

function validProfileVisibility(visibility) {
  return visibility is map
    && visibility.keys().hasOnly([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && visibility.keys().hasAll([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && visibility.dateOfBirth in ['public', 'private', 'friends']
    && visibility.primarySchool in ['public', 'private', 'friends']
    && visibility.secondarySchool in ['public', 'private', 'friends']
    && visibility.university in ['public', 'private', 'friends']
    && visibility.profession in ['public', 'private', 'friends']
    && visibility.professionalQualification in ['public', 'private', 'friends']
    && visibility.country in ['public', 'private', 'friends']
    && visibility.city in ['public', 'private', 'friends']
    && visibility.residentialAddress in ['public', 'private', 'friends'];
}

function validRegistrationState(data) {
  return (!('registrationDetails' in data)
      || validRegistrationDetails(data.registrationDetails))
    && (!('profileVisibility' in data)
      || validProfileVisibility(data.profileVisibility))
    && (!('registrationCompleted' in data)
      || data.registrationCompleted is bool);
}
```

The date expression checks the ISO date shape, not calendar validity. The registration UI must additionally reject impossible dates and future birth dates. The full date remains private by default.

### B. Amend only the users rule allowlists and validations

In `allow create`, add these optional keys to its existing `hasOnly([...])` list:
`registrationDetails`, `profileVisibility`, `registrationCompleted`.

At the end of the existing create predicate, add:
`&& validRegistrationState(request.resource.data)`.

In `allow update`, add those same three keys to the existing affected-keys `hasOnly([...])` list. At the end of the existing update predicate, add:
`&& validRegistrationState(request.resource.data)`.

Keep every existing immutable-field check and the current blockedUsers/preferences validation unchanged. Do not allow clients to modify `uid`, `email`, `role`, or `createdAt`.

For a newly created Auth account, the initial private user document must include `registrationCompleted: false`. This is the explicit onboarding-pending marker; it is permitted only with neither registration map present. The final Step 2 save changes it to `true` and must include both valid maps. Do not allow `true` without both maps, and do not allow a completed record to be reset to `false`. Existing legacy documents that have no `registrationCompleted` field remain valid and are treated as legacy-complete; never infer that a missing field means onboarding is pending.

### C. Friends-only access requires a server-enforced mutual-follow check

Add this helper at the top level:

```firestore
function areMutualFollowers(userA, userB) {
  return exists(/databases/$(database)/documents/follows/$(userA + '_user_' + userB))
    && exists(/databases/$(database)/documents/follows/$(userB + '_user_' + userA));
}
```

Add this collection match before the default-deny block:

```firestore
match /friendsProfiles/{userId} {
  allow get: if isActiveUser()
    && (isAdmin() || request.auth.uid == userId
      || areMutualFollowers(request.auth.uid, userId));
  allow list: if false;

  allow create, update: if isOwner(userId)
    && request.resource.data.keys().hasOnly([
      'userId', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'updatedAt'
    ])
    && request.resource.data.userId == userId
    && request.resource.data.updatedAt == request.time
    && getAfter(/databases/$(database)/documents/users/$(userId))
      .data.profileVisibility is map
    && (!('primarySchool' in request.resource.data)
      || getAfter(/databases/$(database)/documents/users/$(userId))
        .data.profileVisibility.primarySchool == 'friends')
    && (!('secondarySchool' in request.resource.data)
      || getAfter(/databases/$(database)/documents/users/$(userId))
        .data.profileVisibility.secondarySchool == 'friends')
    && (!('university' in request.resource.data)
      || getAfter(/databases/$(database)/documents/users/$(userId))
        .data.profileVisibility.university == 'friends')
    && (!('profession' in request.resource.data)
      || getAfter(/databases/$(database)/documents/users/$(userId))
        .data.profileVisibility.profession == 'friends')
    && (!('professionalQualification' in request.resource.data)
      || getAfter(/databases/$(database)/documents/users/$(userId))
        .data.profileVisibility.professionalQualification == 'friends')
    && (!('country' in request.resource.data)
      || getAfter(/databases/$(database)/documents/users/$(userId))
        .data.profileVisibility.country == 'friends')
    && (!('city' in request.resource.data)
      || getAfter(/databases/$(database)/documents/users/$(userId))
        .data.profileVisibility.city == 'friends');

  allow delete: if isOwner(userId);
}
```

The rules intentionally exclude full DOB and residential address from this shared friends projection. If the product later requires friends-only access to either, use a separately reviewed server-enforced design; do not expose them in a broadly readable document.

### D. Public profile projection

Do not add the registration source map or visibility map to `publicProfiles`. Extend its allowlist only with the explicitly public projection fields:
`primarySchool`, `secondarySchool`, `university`, `profession`, `professionalQualification`, `country`, and `city`.

For every projected field, require the corresponding value in the post-write private user document (use `getAfter(users/{userId})`) to have visibility exactly `public`. Do not add `dateOfBirth` or `residentialAddress` to the public profile allowlist. The client must remove a projected field in the same atomic batch when its visibility changes away from public.

### E. Emulator gate before using this candidate

This patch is not certified until compiled and tested in the Firebase Emulator Suite. In particular, test whether the exact nested map access, getAfter calls, mutual-follow lookups, and atomic multi-document projection writes compile and behave as intended under the deployed Firestore rules version. Enforce a bounded document size and test missing/empty optional school and qualification values. The client must not be allowed to store values in either projection unless the corresponding private visibility value agrees.

**No production rules have been changed.** This patch is for review and emulator validation only. The full existing rules remain the source of truth; apply these additions to that exact source without removing any unrelated rule.


## Registration rules implementation patch — based on the exact rules pasted on 2026-12-19

The complete current rules text has now been supplied again. This patch is specifically for its existing `users/{userId}` and `publicProfiles/{userId}` blocks. All unrelated match blocks must remain byte-for-byte unchanged in the full candidate.

### Validation helpers to add inside the database match

```firestore
function validRegistrationDetails(details) {
  return details is map
    && details.keys().hasOnly([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && details.keys().hasAll([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && details.dateOfBirth is string
    && details.dateOfBirth.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    && details.primarySchool is string && details.primarySchool.size() <= 160
    && details.secondarySchool is string && details.secondarySchool.size() <= 160
    && details.university is string && details.university.size() <= 160
    && details.profession is string && details.profession.size() <= 120
    && details.professionalQualification is string
    && details.professionalQualification.size() <= 160
    && details.country is string && details.country.size() <= 100
    && details.city is string && details.city.size() <= 100
    && details.residentialAddress is string
    && details.residentialAddress.size() <= 300;
}

function validProfileVisibility(visibility) {
  return visibility is map
    && visibility.keys().hasOnly([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && visibility.keys().hasAll([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && visibility.dateOfBirth in ['private']
    && visibility.residentialAddress in ['private']
    && visibility.primarySchool in ['public', 'private', 'friends']
    && visibility.secondarySchool in ['public', 'private', 'friends']
    && visibility.university in ['public', 'private', 'friends']
    && visibility.profession in ['public', 'private', 'friends']
    && visibility.professionalQualification in ['public', 'private', 'friends']
    && visibility.country in ['public', 'private', 'friends']
    && visibility.city in ['public', 'private', 'friends'];
}
```

**Privacy decision:** full birth date and residential address are private-only; the UI should explain this and may offer a separate age-only public setting later. The remaining seven fields support public/private/friends. This prevents accidental publication of a precise home address or full birth date.

### Narrow users rule changes

- Add `registrationDetails`, `profileVisibility`, and `registrationCompleted` to the existing users create allowlist.
- Require both validation helpers and `registrationCompleted == true` on completed email registration.
- Add those three fields to the existing update affectedKeys allowlist, retaining all existing immutable uid/email/role/createdAt checks and the existing timestamp check.
- For updates, validate the complete resulting maps and require `registrationCompleted == true`.
- Existing users are not forced through onboarding: no existing document is rewritten and no rule requires a field on reads.

### Friends-only projection rule

Do not put friends-only values in `publicProfiles`. Add a separate `friendsProfiles/{userId}` document containing only the fields currently marked friends. Read access must require an active user and mutual follows, using the exact IDs `request.auth.uid + '_user_' + userId` and `userId + '_user_' + request.auth.uid`, and verify both documents' followerId, targetId, and targetType values. Owner/admin may read; only the owner may create/update; deny deletes. The write allowlist must exclude dateOfBirth and residentialAddress.

The user document remains the authoritative private source. The client must update the private source and the public/friends projections in a single Firestore batch. Because Firestore rules cannot prove that a separate projection is always synchronized when only one document is written, emulator tests must explicitly verify the intended batched write path and reject direct attempts to put private fields in either projection.

### Important implementation boundary

This is a review patch specification, not yet a compiled full rules file. The repository's existing `rebuild/firestore.rules` is a separate smaller ruleset and is not the supplied production rules. Do not wire it to `firebase.json`, deploy it, or replace the production rules with it. The complete candidate must be generated from the exact full source text, then compiled and tested with the Firebase Emulator Suite before approval.


## Registration UI integration map — source inspection

The current review-branch account flow has been inspected directly:

- `account.html` contains the email/password registration form, Google sign-in, and SMS phone sign-in.
- `saveUserProfile()` creates/merges `users/{uid}` and reserves a username plus a `publicProfiles/{uid}` document.
- Email registration currently creates the Firebase Auth user, saves the basic profile, sends email verification, then signs out.
- Google and phone sign-in currently save a basic profile and proceed directly to the app.
- `auth-guard.js` checks account-control status and starts presence, but currently does not check a registration-completion flag before allowing the user into Home.
- `firebase.json` currently configures Realtime Database rules and Hosting only; it does not point to a Firestore rules file.

### Required coordinated UI behavior

1. Keep sign-in behavior and existing-member access unchanged.
2. For a brand-new email registration, collect Step 1 (full name, email, password, confirmation, date of birth), then Step 2 (primary school, secondary school, university/college, profession, professional qualification, country, city, residential address). Require both steps before creating the final member profile and entering GBD.
3. Preserve the existing email verification requirement. Store a pending registration draft only in page memory until successful account creation; do not place date of birth or home address in localStorage/sessionStorage.
4. Google and phone sign-in: if the Auth account is new and the private user record does not have `registrationCompleted == true`, route to the same onboarding flow before Home. Existing accounts with no registration fields remain usable and are not forced to complete the new form.
5. Add a separate authenticated onboarding page or equivalent state in `account.html`. Do not treat the mere presence of a Firebase Auth session as proof that onboarding is complete.
6. In `auth-guard.js`, after checking accountControls and before starting presence or redirecting to Home, read the user's private account document. Gate only accounts explicitly marked as needing registration; preserve legacy accounts. A newly created account must not bypass the gate by manually opening `/home.html`.
7. Save private registration details and default visibility choices in `users/{uid}`. Update the public profile only with fields explicitly marked public. Keep friends-only values in the separate protected projection. Never publish full date of birth or residential address.
8. Add a Settings section that edits visibility and updates the corresponding projections in one batch. The UI must show each field's current visibility and explain that full birth date and residential address stay private.
9. Add automated tests for email, Google-new-user, phone-new-user, existing-user login, refresh during onboarding, direct Home URL access, and projection privacy.

### Current code files to change after rules candidate passes emulator tests

- `account.html`: two-step registration and new-user routing for email, Google, and phone.
- `auth-guard.js`: registration-completion gate with a legacy-account exception.
- `settings.html`: visibility controls and safe projection updates.
- `member.html` / `public-member.html`: render only fields actually present in the authorized public/friends projection.
- `FIRESTORE-RULES-PROPOSAL.md`: maintain the exact rule patch and test matrix.

No registration UI or authentication code has been changed in this step. The inspected source confirms the account creation paths and guard points, so the implementation can now be made without guessing at existing behavior.


## Exact source received and implementation checkpoint — 2026-12-19

The owner has pasted the complete current Firestore rules into the conversation. The exact source includes account controls, businesses, users, public profiles, usernames, reviews, favorites, support reports, posts/comments/reposts, community posts/reports, follows, conversations/messages, reports, calls/signaling, directory categories, site announcements, admin activity, and default deny.

**Do not deploy or change the live rules from this document.** The next implementation artifact must be a full `firestore.rules.candidate` made by preserving the pasted source and applying only the registration changes below. The current repository has no complete production rules file to use as a source, so the candidate must be transcribed from the supplied source rather than copied from `rebuild/firestore.rules`.

### Exact registration data contract

Private `users/{uid}` fields:

- `registrationCompleted: true`
- `registrationDetails`: exactly `dateOfBirth`, `primarySchool`, `secondarySchool`, `university`, `profession`, `professionalQualification`, `country`, `city`, `residentialAddress`.
- `profileVisibility`: same nine keys. DOB and residential address must always be `private`; other seven values are `public`, `private`, or `friends`.

Public `publicProfiles/{uid}` may contain only the seven non-sensitive registration fields when their corresponding private visibility is `public`. Full DOB and residential address must never be present.

Friends-only `friendsProfiles/{uid}` may contain only the seven non-sensitive fields when their corresponding private visibility is `friends`. Access must be owner/admin or an active user with a verified mutual user-follow relationship. It must never contain DOB or residential address.

### Important compatibility constraint

Do not require registration fields on existing user documents. Existing users retain access. New registrations must be explicitly marked complete before the app guard allows Home. Initial Auth account creation must persist `registrationCompleted: false`; the completed onboarding save changes it to `true`. This explicit marker lets the app guard distinguish new incomplete accounts from legacy accounts whose field is absent, while email verification and Google/phone sign-in can resume onboarding safely.

### Test gate

The existing 12-test suite currently targets `firestore.rules.candidate`, which is not yet present. Do not report those tests as passed until the candidate exists and `npm run test:registration` completes successfully. Expand tests for legacy-account compatibility, public/friends projection consistency, mutual-follow authorization, and existing non-registration paths before production approval.


## Exact source received — 2026-12-19

The complete current Firestore ruleset was supplied directly in the conversation on 2026-12-19. It is the authoritative baseline for the registration candidate. Do not substitute the shorter `rebuild/firestore.rules` file.

### Required registration fields

The private `users/{uid}` document will contain a `registrationDetails` map with exactly these keys:

- `dateOfBirth` — YYYY-MM-DD
- `primarySchool`
- `secondarySchool`
- `university`
- `profession`
- `professionalQualification`
- `country`
- `city`
- `residentialAddress`

The `profileVisibility` map uses the same nine keys. Date of birth and residential address are permanently private. The other seven fields may be `public`, `private`, or `friends`.

### Safe implementation order

1. Preserve the supplied ruleset verbatim as the baseline.
2. Add validation helpers and extend only the private-user create/update rules.
3. Add public and friends-only profile projection rules without exposing date of birth, residential address, or the private maps.
4. Run the registration emulator test suite and resolve every failure.
5. Update the registration UI and auth gate only after the rules candidate passes tests.
6. Keep all changes on the review branch. No production Firebase deployment without explicit approval.

### Compatibility requirements

- Existing accounts without `registrationCompleted` remain able to sign in and use GBD.
- New email, Google, and phone registrations must complete the two-step registration flow before entering Home.
- Private source data and its public/friends projections must be updated atomically and checked using post-write state where required.
- Existing business, feed, messaging, calls, reports, username, and admin rules must remain present and behaviorally unchanged.


### Existing profile-writer compatibility note

The current `member.html` functions `ensureMemberUsername()` and `syncPublicProfile()` merge profile data into `publicProfiles/{userId}`. `syncPublicProfile()` currently writes `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `photos`, `bio`, and `updatedAt`. The registration implementation must preserve these existing public-profile capabilities while ensuring registration fields are projected only according to their visibility. Review the `publicProfiles` allowlist against these existing writes before changing it; do not solve projection cleanup by broadly allowing the private `registrationDetails` map. Because these writes use merge semantics, the visibility-save operation must explicitly remove stale projected keys when a field changes from public/friends to private.

## Required compatibility rule — legacy public-profile field removal

The review-branch writers in `account.html` and `member.html` now use Firestore `deleteField()` transforms to remove legacy sensitive keys from `publicProfiles/{userId}` during account/profile synchronisation. This is a deletion, not permission to publish those values.

Before relying on that cleanup, the final `publicProfiles` update rule must explicitly permit removal of only these legacy keys: `address`, `residentialAddress`, `dateOfBirth`, `age`, `school`, `primarySchool`, `secondarySchool`, `university`, `profession`, `professionalQualification`, `city`, and `country`. Validate the changed-key set and the resulting document so that none of those keys can be newly added or changed to a non-null value. Do not add these keys to a broad general update allowlist. Add emulator tests proving (a) each legacy key can be deleted by its owner, (b) the owner cannot write any of those keys back, and (c) another member cannot perform the cleanup. Until the complete production rules are available in the review branch and these tests pass, treat the client-side cleanup as attempted but not runtime-verified.


## Critical correction — privacy validation supersedes earlier draft helper

The earlier draft of `validProfileVisibility` above permits public/friends values for dateOfBirth and residentialAddress. **Do not copy that earlier helper.** Use this corrected helper in the final candidate:

```firestore
function validProfileVisibility(visibility) {
  return visibility is map
    && visibility.keys().hasOnly([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && visibility.keys().hasAll([
      'dateOfBirth', 'primarySchool', 'secondarySchool', 'university',
      'profession', 'professionalQualification', 'country', 'city',
      'residentialAddress'
    ])
    && visibility.dateOfBirth == 'private'
    && visibility.residentialAddress == 'private'
    && visibility.primarySchool in ['public', 'private', 'friends']
    && visibility.secondarySchool in ['public', 'private', 'friends']
    && visibility.university in ['public', 'private', 'friends']
    && visibility.profession in ['public', 'private', 'friends']
    && visibility.professionalQualification in ['public', 'private', 'friends']
    && visibility.country in ['public', 'private', 'friends']
    && visibility.city in ['public', 'private', 'friends'];
}
```

The completed registration state must also be enforced as a single consistent state: if `registrationCompleted` is true, both `registrationDetails` and `profileVisibility` must exist and pass their validators. Do not permit a client to mark registration complete while omitting either map. Initial account creation must set `registrationCompleted: false` and omit both maps; the completed Step 2 save must set it to `true` and include both valid maps. Existing legacy accounts with no `registrationCompleted` field remain usable and must not be forced through onboarding.

The friends projection must be validated against the matching `users/{userId}` source values as well as its visibility map. Merely checking that a field is marked `friends` is insufficient: require each projected value to equal the corresponding `getAfter(users/{userId}).data.registrationDetails.<field>` value. Apply the same value-equality and visibility check to every public projection field. For each atomic visibility update, the client must remove fields from a projection when their visibility changes away from that projection's audience.

These corrections are required before assembling the full candidate. They do not change deployed rules.


## Superseding correction — call-event rules must match all current outcomes

This section supersedes the earlier **Finding 2** requirements that only authorize `callStatus == 'missed'`, require an 11-field document, and require `createdAt == request.time`. Those earlier requirements are not compatible with the current `messages.html` writer and must not be copied into the final rules unchanged.

### Verified client write shape

The current `recordCallEventInDM(data, id, kind, role, outcome)` writer creates the deterministic message ID `call-<callId>-<role>` and writes these required fields:

- `senderId`, `senderName`, `text`, `callEvent`, `callAudienceUid`, `callDirection`, `callPeerName`, `callType`, `callStatus`, `callId`, `createdAt`.
- It writes `callDurationSeconds` only when `callStatus == 'completed'`.
- `callStatus` is one of `missed`, `declined`, or `completed`.
- `callDirection` is `caller` or `callee`; `callType` is `voice` or `video`.
- `callAudienceUid` and `senderId` are both the signed-in account UID. The audience UID is the caller ID for caller-direction events and the callee ID for callee-direction events.
- The event timestamp is selected from `endedAt || rejectedAt || updatedAt || createdAt` on the call snapshot, falling back to a server timestamp if none is present. Therefore, a rule requiring `createdAt == request.time` unconditionally will reject legitimate events whose timestamp is copied from the call record.

### Required dedicated validation

Keep the normal message allowlist unchanged and add a separate, narrowly-scoped call-event create alternative. It must:

1. Require an authenticated conversation participant and an existing parent conversation with exactly two participants.
2. Allow exactly the 12 base fields listed above, plus `callDurationSeconds` only for completed events. Reject all other keys.
3. Require `callEvent == true`, `senderId == request.auth.uid`, `callAudienceUid == request.auth.uid`, valid direction/type/status enums, bounded strings, and a non-empty `callId`.
4. Bind the call ID to the parent conversation and verify caller/callee identities and the two-member participants list against the parent conversation. Verify the direction and peer name against the corresponding caller/callee fields in the call document; never trust client-supplied peer names by themselves.
5. Require `callDurationSeconds` to be a non-negative integer within a defensible upper bound for completed events. Require it to be absent for missed and declined events.
6. Validate `createdAt` against the selected timestamp in the referenced call document (`endedAt`, then `rejectedAt`, then `updatedAt`, then `createdAt`), or against `request.time` only when the writer falls back to `serverTimestamp()`. Do not simply require request.time for every event.
7. Match each event outcome to a legitimate terminal call state using the actual call lifecycle schema. Inspect the current call creation/update code before writing this condition; do not assume every declined or missed call has the same status transition.
8. Preserve the deterministic event ID and audience isolation. The renderer filters call events to the account named by `callAudienceUid`.

### Outstanding semantic issue

The current call listener can treat an ended, never-accepted call as missed. A quick caller cancellation may therefore look like a missed call to the callee. Rules should not pretend to distinguish timeout from cancellation until the call lifecycle records those outcomes explicitly. Add a distinct outcome/state in the call writer and rules together if this distinction is to be fixed.

### Tests required before release

Test each of the three outcomes for both caller and callee, voice and video types, completed duration present/valid, duration absent on non-completed events, copied call timestamps, server-timestamp fallback, duplicate event prevention, wrong audience/direction/peer, spoofed sender, unknown call ID, wrong conversation/participants, invalid terminal state, and extra fields. Also verify the event plus conversation preview update remains atomic. No live rules should be published until the full original rules are preserved, the candidate compiles, and the emulator suite passes.


## Verified call lifecycle — cancellation is currently indistinguishable from a missed call

Inspection of the current `messages.html` call writer/listener confirms these call-document transitions:

- Outgoing call creation: `status: 'ringing'`, with `conversationId`, `callerId`, `calleeId`, `callerName`, `calleeName`, `participants: [callerId, calleeId]`, `callType`, and `createdAt`.
- Acceptance: only from `ringing` to `accepted`, adding `acceptedAt` and `updatedAt`.
- Decline: only from `ringing` to `rejected`, adding `rejectedAt` and `updatedAt`.
- End: from `ringing` or `accepted` to `ended`, adding `endedAt`, `durationSeconds`, and `updatedAt`.
- The listener interprets `ended` without `acceptedAt` as `missed`, `rejected` as `declined`, and `ended` with `acceptedAt` as `completed`.

### Required correction before release

There is currently no distinct `cancelled` call state. A caller who ends a ringing call and a callee who never answers both produce `status: 'ended'` without `acceptedAt`; both are consequently recorded as missed for each participant. This is a real semantic bug, not merely a rules issue.

A coordinated client + rules change is required:

1. Introduce a distinct terminal `cancelled` state for caller cancellation while the call is still ringing, with a server timestamp field (for example `cancelledAt`).
2. Ensure failed call setup and late-created call cleanup are not misreported as recipient-missed calls. They should use a separate safe terminal reason/state, or suppress history events for setup failures.
3. Keep `rejected` for callee decline and `ended` after acceptance for completed calls. A genuinely unanswered call should only become `missed` after an explicit timeout/expiry transition, not merely because any participant ended it.
4. Update the call listener, event writer, event renderer, and Firestore call-transition rules together. Add a distinct caller-only cancellation history event if desired; do not create a callee missed-call alert for cancellation.
5. Add emulator tests for caller cancellation, callee decline, unanswered expiry, accepted-and-ended completion, failed setup, and late creation cleanup.

Do not add `cancelled` to the event rules until the client writer actually emits that event, and do not deploy a rule that assumes the new state before the client and tests are updated.


## Emulator readiness check — candidate rules file is missing

Verified on review branch `feat/gbd-settings-complete-dec19`:

- `firebase.emulator.json` configures Firestore rules as `firestore.rules.candidate`.
- `package.json` runs `firebase emulators:exec --config firebase.emulator.json --only firestore "node --test tests/firestore-registration.test.mjs"`.
- `tests/firestore-registration.test.mjs` reads `../firestore.rules.candidate` and intentionally throws a clear error if that file is absent.
- The review branch tree does not contain `firestore.rules.candidate` or a complete root-level `firestore.rules`; `rebuild/firestore.rules` is only a small, unrelated rules sample and is not a safe substitute.

Therefore the emulator suite is currently blocked before tests can execute. Do not create a placeholder or point the emulator at `rebuild/firestore.rules`: that would create a false sense of security and would not test the real application rules. Restore the owner's complete current Firestore rules as a review-only candidate first, preserve every existing collection match, then run the emulator suite and add the call lifecycle tests. This is a repository/test-readiness finding only; it does not indicate that deployed Firebase rules are missing.


## Owner-supplied rules audit — exact call-event mismatch

The complete owner-supplied rules have now been compared with the current `messages.html` writer and call listener on this review branch.

### Confirmed denials

1. **Declined and completed event documents are denied.** The only event branch is `validMissedCallEvent()`, which requires `callStatus == 'missed'`. The client writes `missed`, `declined`, and `completed`.
2. **Completed event documents are denied by the field allowlist.** The client adds `callDurationSeconds` for completed events; the rules' event `hasOnly(...)` excludes it.
3. **Event timestamps are incompatible.** The client event writer uses the call's `endedAt`, `rejectedAt`, `updatedAt`, or `createdAt` timestamp as `createdAt`, falling back to a server timestamp only if none exists. The rules require `createdAt == request.time`. Historical call timestamps therefore fail that condition. Do not silently replace the event's original time with request.time if chronological call history is required; validate the timestamp against the referenced call's authoritative terminal timestamp instead, with a narrowly defined fallback.
4. **Caller cancellation is misclassified.** The current call rules permit the caller to change `ringing` to `ended`; the client listener interprets any `ended` call without `acceptedAt` as missed. The call-creation cleanup path can also mark a ringing call `ended`. A distinct cancellation outcome and an explicit unanswered-call timeout are needed.

### Required coordinated correction

- Keep ordinary message validation unchanged and keep call events in a separate strict allowlist branch.
- Permit only the three event outcomes actually emitted by the client, with exact per-outcome fields. Require `callDurationSeconds` only for completed events and validate its numeric bounds.
- Bind each event to an existing call and its conversation participants; preserve the private audience rule so only the intended caller/callee copy can be written and read.
- Validate `createdAt` against the correct call lifecycle timestamp, not an unrelated client-provided value. The event's audience and direction must agree with caller/callee identity.
- Add a distinct caller-cancelled state. Only a call that remains unanswered through the defined timeout may produce a missed-call event. Setup failures and caller cancellations must not create missed-call entries.
- Update client writer, listener, renderer, call transition rules, and emulator tests together.

### Other rule/client compatibility items to test

- The conversation `validUnreadCountsChange()` already contains the signed-in user's own 0-to-1 transition. No unread-count rules change is currently justified; verify the client mutation patterns with tests instead.
- The registration schema documented above still needs its client transaction and all multi-document writes tested against the complete owner-supplied rules.
- Existing call signaling, voice-to-video upgrade, receipts, deletion, forwarding, wallpaper, and conversation metadata permissions must be regression-tested.

**Status:** source rules received and audited. This document is still a proposal, not an executable candidate. No Firebase rules were published and production remains unchanged. The next safe implementation step is to add the exact source as a review-only rules file, apply the narrow coordinated changes, restore the emulator test fixture, and run the suite before any release approval.


### Call cancellation write-site inventory

A fresh scan of the review-branch `messages.html` found five places that currently turn an unanswered/ringing call into `ended`:

- Late call-document creation cleanup after the 20-second create timeout.
- Cleanup when call creation completes after the user has already cancelled the attempt.
- Outgoing-call setup failure cleanup.
- Incoming-call acceptance setup failure cleanup.
- The normal End Call action, which handles both `ringing` and `accepted`.

The listener currently treats every `ended` call without `acceptedAt` as missed. Therefore, the correction must distinguish intent at all five write sites rather than only changing the End Call button:

- Caller stops an outgoing ringing call: `cancelled`.
- Local setup failure or late-create cleanup: a non-missed terminal state (use `cancelled` only if the call document was created and the caller initiated cancellation; otherwise use a dedicated `failed` state if the product needs failure history).
- Accepted call ended by either participant: `ended` with `acceptedAt` and duration.
- Callee explicitly declines: retain `rejected`.
- A genuinely unanswered call: transition to a distinct `missed` state only after the chosen timeout has elapsed.

The call rules must authorize only the intended actor and legal transition for each state. The listener must ignore `cancelled` and `failed` for missed-call alerts/history. The event writer must be invoked only for `missed`, `rejected`, and accepted-then-`ended` outcomes. Add emulator tests for every transition and verify that cancellation never creates a missed-call message for either participant.


### Candidate-file gate — repository verification

Checked the review branch root and searched the connected repository for `validMissedCallEvent`. The root contains `FIRESTORE-RULES-PROPOSAL.md`, `firebase.emulator.json`, and `database.rules.json`, but no complete Firestore rules source file. The repository code search also returned no indexed match for the supplied Firestore helper.

The emulator config points at `firestore.rules.candidate`, and the registration test explicitly fails when that file is absent. Therefore the candidate cannot safely be reconstructed from the repository. The full owner-supplied rules text is the source of truth; do not substitute `database.rules.json`, the small sample under `rebuild/`, or a partial reconstruction.

**Release gate:** add the complete exact Firestore rules source as a version-controlled review-branch file first. Then derive `firestore.rules.candidate` from that full source, make the narrow call-event and lifecycle changes, and run the existing emulator suite. Until the complete source is present as a file, do not edit the call client to emit new states that the live rules may reject.
