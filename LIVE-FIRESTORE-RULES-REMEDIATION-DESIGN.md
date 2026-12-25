# Live Production Firestore Rules — Review-Only Remediation Design

**Status:** Proposal only. Not deployable. Not published.  
**Target review branch:** `review/education-autocomplete-only`  
**Production project:** `global-business-director-7b2ee`

## Safety boundary

This document is a design and test specification, not a replacement rules file. The live production rules supplied by the project owner remain the authoritative baseline. Do not copy this document into Firebase Console, do not publish rules, and do not replace unrelated match blocks. Preserve the existing business, posts, follows, conversations, calls, reports, admin, and catch-all rules unless a separate tested change is approved.

The existing repository file `firestore.rules.candidate` is not the live production baseline and must not be treated as one.

## Confirmed client/rules incompatibilities

The review of `account.html` and `member.html` found these mismatches against the supplied live rules:

1. Registration creates `users/{uid}` without the required `role: "customer"`, and includes fields the live create allowlist rejects, including `status`, `registrationCompleted`, `registrationDetails`, and `profileVisibility`.
2. Registration/onboarding later updates `registrationDetails`, `profileVisibility`, and `registrationCompleted`, which are not permitted by the live user update allowlist.
3. The profile editor batches writes to `users/{uid}`, `publicProfiles/{uid}`, and `friendsProfiles/{uid}`. The live rules contain no `friendsProfiles` match, so the entire atomic batch is denied.
4. The profile editor's public projection can contain education, work, location, and other profile fields, but the live `publicProfiles` allowlist currently permits only a smaller set of fields.
5. A rejected write in the batch prevents the other profile writes from committing; a later read-back check cannot repair this.

## Recommended data-boundary design

Keep three data scopes distinct:

### A. Private account document — `users/{uid}`

- Owner-only read and write, subject to the existing active-account checks.
- Keep authentication identity and private account details here.
- Permit only the fields actually required by the client, with explicit type and size validation.
- Keep date of birth, residential address, private registration details, and privacy preferences here.
- Preserve immutable identity fields: document UID, email (unless a separately designed verified-email change flow exists), role, and creation timestamp.
- Require `role == "customer"` for ordinary self-registration; never let a user promote their own role.
- Use server timestamps for creation/update timestamps and validate them consistently.
- Do not add broad unrestricted map writes. Validate nested registration and visibility maps by allowed keys and value types.

### B. Public directory projection — `publicProfiles/{uid}`

- Public read only for fields intentionally discoverable; owner-controlled create/update only.
- Store only the public projection. Do not copy private DOB, exact residential address, private registration details, or private visibility settings into this document.
- Validate every supported public field and its type/maximum length.
- The client must construct the projection by filtering each field according to its selected visibility. Rules should additionally reject known private fields so a client bug cannot publish them.
- Do not assume a field is private merely because the UI hides it; enforce the boundary in the database rules.

### C. Friends-only projection — `friendsProfiles/{uid}` (if the product truly needs a separate collection)

- First decide whether this collection is necessary. Prefer a single public profile plus client-side visibility-safe reads only if that can be enforced without exposing friends-only values to the public.
- If retained, create an explicit match block; catch-all currently denies it.
- Owner-only create/update. Readers must satisfy a server-verifiable relationship condition, not a client-supplied boolean or arbitrary list.
- Define the exact friendship model before writing rules. The current follows model is directional (`followerId`, `targetId`, `targetType`); a one-way follow must not automatically be treated as mutual friendship unless product requirements explicitly say so.
- Avoid rules that perform unbounded relationship lookups. Confirm Firestore rules document-access-call limits for the proposed read path.
- Do not expose private DOB or residential address through this collection.

## Client changes required before rules can be finalized

1. Align registration payloads with the approved private-user schema. Include `role: "customer"`; remove unsupported `status` and client-controlled privileged fields.
2. Choose one canonical place for registration completion data. Do not write the same private fields into multiple documents without a clear reason.
3. Ensure profile Save writes only fields permitted by the corresponding document schema.
4. Either remove the `friendsProfiles/{uid}` batch write or implement and test the explicit friends-only collection design above.
5. Ensure public profile writes are a strict allowlisted projection and never include DOB, exact residential address, or private visibility settings.
6. Ensure username creation remains atomic with the matching public profile username field, preserving the existing `getAfter()` consistency check and username format validation.
7. Keep the UI's save flow atomic where required, and show a clear error if any write fails. Do not report success until the write has committed and the expected document values have been read back.

## Emulator test matrix — required before any production proposal

### Registration

- Anonymous user cannot create a user document.
- Authenticated user can create only their own document.
- Self-registration succeeds only with `role: "customer"` and the approved field set.
- Missing role, non-customer role, extra fields, mismatched UID, invalid timestamp, and oversized/invalid values are denied.
- User cannot change UID, email, role, or createdAt after creation.
- User cannot set admin or privileged account-control fields.
- Test email, Google, and phone registration payloads separately; each must use the same approved schema or a documented provider-specific subset.

### Private profile

- Owner can save allowed private profile fields and privacy preferences.
- Another user cannot read or write the private user document.
- DOB and residential address remain private.
- Invalid nested maps, unknown keys, wrong types, and overlong strings are denied.
- Owner cannot change immutable identity fields.

### Public profile

- Public can read only the public projection intended for discovery.
- Owner can create/update their own public projection.
- Non-owner writes are denied.
- DOB, residential address, private registration data, and visibility-control maps are rejected.
- Each optional field is tested both when visible and when hidden.
- Username reservation and public-profile username update succeed atomically; duplicate or malformed usernames fail.

### Friends-only profile (only if retained)

- Owner can create/update their own friends projection.
- Unauthenticated users and unrelated users are denied.
- One-way followers are denied if the product definition requires mutual friendship.
- Mutual friends can read only the approved friends-only projection.
- Private DOB and residential address remain unavailable.
- Relationship lookups remain within Firestore rules access-call limits.

### Regression

- Existing business create/update/read permissions remain unchanged.
- Existing posts/comments/reposts permissions remain unchanged.
- Existing follows permissions remain unchanged.
- Existing conversations/messages/calls permissions remain unchanged.
- Existing reports/support/admin permissions remain unchanged.
- Catch-all deny remains in place.

## Acceptance gates

Do not propose publishing until all of the following are true:

1. The exact live production rules have been captured as a complete, versioned review baseline without omissions.
2. The proposed full rules file is derived from that baseline, changing only the reviewed match blocks and helpers required for them.
3. Emulator tests above pass against that exact proposed file.
4. Existing core regression tests pass after being updated to target the exact proposed file.
5. Registration and profile-save browser tests pass for the supported auth methods.
6. A human review confirms public/private field boundaries and confirms no unrelated permissions were broadened.
7. The project owner explicitly approves a production deployment.

**Current checkpoint:** The incompatibilities and target data boundaries are documented. No application code, Firebase rules, or production service has been changed by this proposal. The next implementation step is to create a complete review-only rules candidate from the exact live rules baseline, then add emulator tests before touching client payloads or production.