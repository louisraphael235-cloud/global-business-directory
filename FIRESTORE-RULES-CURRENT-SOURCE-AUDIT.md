# GBD Firestore rules — current source audit (2026-12-20)

**Scope:** review-only comparison of the complete Firestore rules supplied by the owner with current production-branch client code. No production rules, production branch files, or live data were changed. This audit supersedes older proposal notes where they conflict.

## Already correct in the supplied rules

- `validUnreadCountsChange()` already permits the signed-in participant's own unread count to change from 0 to 1. Do not add a duplicate branch.
- Message creation already has a separate strict call-event alternative for `missed`, `declined`, and `completed`, including optional `callDurationSeconds`. Keep normal-message validation strict.
- The current `messages.html` call-event writer uses `createdAt: serverTimestamp()`, so the `createdAt == request.time` rule check matches this write. The original call timestamp is used only to decide whether to update the conversation preview.

## Confirmed client/rules mismatches

### Private registration details

Current `account.html` creates a pending user with `registrationCompleted: false`, then completes registration by writing `registrationDetails`, `profileVisibility`, and `registrationCompleted: true` to `users/{uid}`. The supplied user create/update allowlists omit these fields, so registration and profile-detail saves are denied.

Actual client schema:
- `registrationDetails`: `dateOfBirth`, `primarySchool`, `secondarySchool`, `university`, `profession`, `professionalQualification`, `country`, `city`, `residentialAddress`.
- `profileVisibility`: `age`, `primarySchool`, `secondarySchool`, `university`, `profession`, `professionalQualification`, `country`, `city`.

The visibility map uses **age**, not `dateOfBirth`, and has no residential-address control. The current UI offers only `public` or `private`. Keep full DOB and residential address private; only a derived age may be projected publicly when `profileVisibility.age == 'public'`.

Validate exact map keys, bounded strings, ISO DOB shape, visibility values, and onboarding transitions. Allow a pending account with `registrationCompleted: false` and no detail maps; allow completion only with both valid maps; do not allow a completed account to reset to false. Legacy accounts with the marker absent must remain usable.

### Public profile projection

Current `member.html` writes `photos` (up to 10 Cloudinary HTTPS strings) and eight derived public fields to `publicProfiles/{uid}`: `age`, `primarySchool`, `secondarySchool`, `university`, `profession`, `professionalQualification`, `country`, and `city`. Each derived field is either a bounded value or null. The supplied allowlist omits all these fields and `photos`, so public-profile sync is denied.

Add only these projected fields with strict validation. Never allow `dateOfBirth` or `residentialAddress` in the public document.

### Settings preferences

Current `settings.html` writes `preferences.theme` as `white`, `purple-white`, or `purple-black`; `themeChoiceVersion: 2`; and `preferences.sounds` with exactly `voice`, `video`, `message`, and numeric `volume` (0–100). It also writes `preferences.profileVisible`.

The supplied preferences allowlist omits `themeChoiceVersion` and `sounds`, and the theme enum allows only `light`, `dark`, and `system`. Add only the exact client-used keys, validate sound names against Settings options, bound volume, and preserve the existing boolean checks.

### Username reservation transaction

New registration creates the username reservation and matching public profile in one Firestore transaction. The supplied public-profile rule uses `get()` to inspect `usernames/{username}`. Use the post-write view (`existsAfter()` / `getAfter()`) for this atomic create and verify both username `userId` and `username` match the authenticated owner and requested handle. Preserve format and uniqueness checks.

## Call lifecycle issue

The current client changes a still-ringing call to `ended` in cleanup paths (late creation cleanup, caller cancellation, outgoing setup failure, and incoming acceptance setup failure). The listener treats any `ended` call without `acceptedAt` as missed. This can create false missed-call history when a caller cancels or setup fails.

Coordinate a distinct caller-cancelled / setup-failed outcome and an explicit unanswered timeout with the call writer, listener, renderer, and call transition rules. Emit a missed event only after a genuinely unanswered call reaches the defined timeout. Preserve `rejected` for callee decline and accepted-then-ended for completed calls. Do not change the server-timestamp validation to trust client-supplied historical times.

## Emulator and release gate

The repository already has `firebase.emulator.json`, `package.json`, and core/profile/registration tests configured to load `firestore.rules.candidate`. That candidate file is absent, so the suite cannot yet validate the supplied rules.

Next steps on the isolated review branch:
1. Transcribe the exact owner-supplied complete rules into `firestore.rules.candidate`, preserving every match block and default deny.
2. Apply the narrow registration, public-profile, preferences, and username transaction compatibility changes above.
3. Coordinate and test call cancellation / missed-timeout semantics.
4. Run the Firestore Emulator Suite and add missing message/call regression tests.
5. Review the complete candidate diff and request separate approval before any production rules release.

Do not add a Firestore deployment mapping to production `firebase.json` or publish rules during this review.
