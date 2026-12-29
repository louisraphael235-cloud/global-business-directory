# GBD Firestore Privacy and Business-Email Migration Plan

**Branch:** `review/approved-home-feed-message-design-dec28`  
**Target project for eventual verification:** `gbd-rebuild` (must be explicitly selected; repository defaults still point to the legacy project)  
**Status:** planning only. No client code, user data, production configuration, or deployed rules changed.

## Purpose

Prepare a safe migration before tightening Firestore rules. The two known exposure/compatibility risks are:

1. Personal profile fields are permitted in a collection readable by all active users, even though Firestore rules cannot hide individual fields within a readable document.
2. Business creation currently writes `ownerEmail` into a business document that is readable by active users when the listing is approved.

Do not deploy stricter rules until the data and all client writers/readers have been migrated and emulator-tested.

## A. Personal profile privacy

### A1. Confirm the source of truth and inventory all paths

- Treat `users/{uid}` as the private source of truth for account/profile details.
- Inspect every writer and reader for `users`, `publicProfiles`, and `friendsProfiles` before changing the schema. The reviewed `member.html` public-profile sync currently writes only `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `bio`, and `updatedAt`; confirm there are no additional writers elsewhere.
- Confirm the exact shape and ownership of `profileVisibility`, including how each field is represented. Do not infer a schema for `customDetails`; define and validate it separately first.
- Confirm all profile display surfaces and search/directory queries that currently depend on public profile fields.

### A2. Define projection rules

- `publicProfiles/{uid}`: identity and profile fields explicitly set to public, plus only the minimum fields required for public discovery.
- `friendsProfiles/{uid}`: fields explicitly set to friends, and only fields permitted for mutual friends.
- `users/{uid}`: private source values and account-only details; readable only by the owner and authorized admin paths already established by the baseline.
- Fields set to private/Only me must appear in neither public nor friends projections.
- Residential address, registration email, phone number, and other account/contact data remain private by default unless a separately reviewed product requirement explicitly says otherwise.
- A visibility value must be normalized consistently. Existing rules use `private`, `public`, and `friends`; map the user-facing “Only me” choice to `private` rather than introducing a fourth value without a full migration.

### A3. Backfill safely

1. Export or otherwise take a recoverable backup of affected profile documents before mutation.
2. Build a dry-run report showing each UID, fields currently present in each projection, and the target public/friends/private destination. Do not print private values in logs.
3. Resolve ambiguous fields and malformed visibility settings to private by default.
4. Write the sanitized public projection and friends projection from the private source of truth.
5. Verify counts, field names, and representative owner/friend/stranger reads.
6. Only after successful verification, remove sensitive fields from existing public documents and stale fields from friends projections.
7. Record failures and support safe retry; never delete the private source values as part of projection cleanup.

### A4. Update client writers and readers

- Update the profile save/sync path so it writes the private source first, then creates the two projections from the selected visibility settings.
- Ensure a failed projection write is surfaced and retried; do not report a complete save while projections are stale.
- Ensure profile views select the appropriate projection based on viewer relationship and never fetch private source data for another user.
- Keep the minimal current public identity projection unless the product explicitly approves additional public fields.
- Define and test the `customDetails` data model before allowing it into either projection.

### A5. Tighten rules only after migration

- Add exact field allowlists and type/length checks for each projection based on the final writer contract.
- Reject private fields in `publicProfiles` and friends-only/private fields in `friendsProfiles`.
- Do not rely on rules to inspect another document's map and implement arbitrary field-level privacy at read time; Firestore rules do not filter document fields.

## B. Business owner email migration

### B1. Confirm all business data access

- Inventory every business create, update, list, detail, admin, contact, and directory reader.
- The reviewed member business creation payload includes `ownerEmail`, timestamps, business identity/details, and media URLs. Confirm all fields and every write path before defining a final allowlist.
- Confirm whether the UI actually displays owner email publicly, only to the owner/admin, or uses it for notifications. Do not silently remove a required workflow.

### B2. Choose the least-exposure design

Preferred default:
- Do not store owner email in the publicly readable `businesses/{businessId}` document.
- Derive the signed-in owner's own email from Firebase Authentication where appropriate for owner-only UI.
- If a persistent private business contact record is genuinely required, use a separate owner-only document (for example, a private business contact subcollection) with a narrowly scoped rule. Final path and schema must be chosen only after all readers/writers are inspected.
- Public business contact details intentionally supplied as business contact information (for example, a public business phone or website) must be distinguished from the account owner's private login email.

### B3. Migrate existing records

1. Back up affected business documents.
2. Generate a dry-run inventory of business IDs containing `ownerEmail` and identify which screens consume it.
3. Move any required private contact value to the approved owner-only location, or confirm it is safely available from Authentication.
4. Update client writers so new business documents no longer include `ownerEmail`.
5. Update all readers to use the approved private source only when authorized.
6. Verify approved listings remain publicly readable without exposing owner login email.
7. Remove `ownerEmail` from existing public business documents only after the replacement path is verified.

### B4. Tighten business rules

- Define the exact `businesses` create/update allowlist from the migrated client payload.
- Validate required strings, optional strings, arrays, timestamps, media URL format, owner identity, and status transitions.
- Keep owner approval/rejection and verification admin-only.
- Preserve the reviewed owner resubmission path: an owner may move their own approved listing back to pending only when reviewed business detail fields change.
- Reject `ownerEmail` from public business documents after all writers and existing records are migrated.

## C. Required emulator verification

Run against an explicitly selected emulator/project configuration for `gbd-rebuild`; never use a deploy command.

### Profile matrix
- Owner can read and update their private source.
- Stranger can read only the public projection.
- Mutual friend can read public plus friends projection, but not private source.
- Non-mutual user cannot read friends projection.
- A field set to private is absent from both projections.
- A field set to friends is absent from public projection and visible only to mutual friends.
- A field set to public appears in public projection.
- Registration email, phone, and residential address remain private.
- Malformed or missing visibility settings default to private.
- Projection writes reject unknown fields and wrong types.

### Business matrix
- Owner can create a business without `ownerEmail`.
- Active users can read approved public business data without owner login email.
- Non-owner cannot read the private business contact record.
- Owner can read their private contact record; another owner cannot.
- Owner cannot approve, reject, or verify their own listing.
- Owner can resubmit an approved listing to pending only when reviewed details change.
- Admin-only approval/rejection/verification still works.
- Unknown fields, malformed timestamps, invalid media URLs, and oversized values are rejected.

### Regression matrix
- Registration, login, profile edit, public directory, business creation, business edit/resubmission, admin review, search, and profile rendering continue to work.
- Confirm no stale client cache or old projection makes private fields appear after refresh.
- Test two separate accounts and an admin account.

## D. Execution gates and release boundary

1. Complete writer/reader inventory.
2. Approve the final projection and private business-contact schemas.
3. Implement client changes on the review branch only.
4. Produce dry-run migration reports and backups.
5. Run migration in a controlled non-production test dataset.
6. Run the complete Firestore Emulator matrix and regression tests.
7. Review the full code/rules/data-migration diff.
8. Obtain explicit release approval before any production data migration, rules deployment, or app deployment.

**No production change is authorized by this plan.** The review rules remain unverified until emulator compilation and tests pass.

## E. Separate queued request — registration language selector

The owner requested a compact searchable language selector on the registration screen (not the public home screen), with the chosen language applied across the supported GBD interface and saved for later. The same selector should later be available in Settings so the user can change it. Settings work is explicitly deferred. The owner asked for a text example first and has not approved implementation. This is a separate product task and must not be mixed into the Firestore rules or privacy migration work.


## C. Additional client-path findings (reviewed Dec 29)

The initial business-email migration inventory must include **both** business creation entry points:

- `member.html` creates a business record with ownerId, ownerEmail, status, timestamps, business details, and uploaded media URLs.
- `businesses.html` independently creates a business record with ownerId, ownerEmail, businessName, category, country, city, address, description, offerings, phone, website, status, createdAt, updatedAt, photos, profilePhoto, and coverPhoto. Its edit path updates business fields/media but does not rewrite ownerEmail.

The inspected public `business.html` reader uses approved business identity, description, offerings, public phone/address/location, website and media. No ownerEmail reference was found there. The owner-email removal must still inspect admin screens, notification/email workflows, and every remaining repository writer before deciding whether any private business contact document is needed. Business verification request writers also set `verificationStatus`, `verificationRequestedAt`, and `updatedAt`; include these fields in the final allowlist only with the matching admin transition checks.

The public profile projection has several dependent readers:

- `public-member.html`: displayName, username, city, country, bio, profilePhoto, coverPhoto and verification state.
- `home.html`: public identity/avatar/verification lookups used by feed and member UI.
- `messages.html`: member chat contact details, avatars, and member conversation creation.
- `member.html`: currently writes a minimal public projection (userId, username, displayName, profilePhoto, coverPhoto, bio, updatedAt); the profile edit form inspected here currently saves displayName and bio to `users/{uid}`, then syncs that minimal projection.

The reviewed member flow does not demonstrate the full profileVisibility/friendsProfiles workflow or saving the expanded personal fields. Do not invent a backfill mapping yet. Locate the actual profile editor/registration writers and all remaining readers, then finalize the public/friends/private projection contract. Keep residential address and registration contact details private by default. Preserve public profile fields needed by existing readers until those readers are migrated.

**Status:** inventory expanded; still static review only. No migration, client edit, emulator test, or deployment has occurred.


## D. Registration and Settings compatibility checks (Dec 29)

The inspected `account.html` registration helper writes the login email and account fields to `users/{uid}`, then creates/merges a minimal `publicProfiles/{uid}` projection containing userId, username, displayName, profilePhoto, coverPhoto, bio, and updatedAt. Preserve this writer's contract or migrate it deliberately before enforcing a public-profile allowlist.

The inspected `settings.html` display-name save writes displayName/updatedAt to both `users/{uid}` and `publicProfiles/{uid}`. Its current profile privacy checkbox writes a single `preferences.profileVisible` boolean to the private user document; it does not implement the requested per-field Public/Friends/Only-me controls or populate `friendsProfiles`. Do not treat profile discovery visibility as field-level privacy. The user has asked to defer Settings UI changes, so this review must not alter Settings; it only records this compatibility requirement for the later profile-privacy implementation.

The registration email remains in the private `users/{uid}` record and is not part of the inspected minimal public profile writer. Preserve that separation.


## E. Admin review dependency and business write contract (Dec 29)

Before removing legacy `businesses.ownerEmail`, refactor `admin/review.html`: both its pending-listing and pending-verification panels currently display that field. Use an admin-only lookup of `users/{ownerId}.email` (the existing `admin/members.html` page already joins businesses to users by ownerId and reads the email from the user record), or a trusted backend private view. Do not make a new public contact document. The migration sequence must update and test this admin view before removing ownerEmail from new writes and before migrating old records.

Business writer inventory observed in the reviewed pages:

- Owner creation: ownerId, legacy ownerEmail, businessName, category, country, city, address, description, offerings, phone, website, status=pending, createdAt, updatedAt, photos, profilePhoto, coverPhoto.
- Owner edits: businessName, category, country, city, address, description, offerings, phone, website, photos, profilePhoto, coverPhoto, updatedAt; important changes to an approved listing set status=pending for review.
- Owner verification request: verificationStatus=pending, verificationRequestedAt, updatedAt.
- Owner photo management on business detail: profilePhoto, coverPhoto, photos, updatedAt.
- Admin listing moderation: status=approved/rejected, updatedAt.
- Admin verification moderation: verified, verificationStatus=approved/rejected, verificationReviewedAt, updatedAt.

The final rules must enforce these as distinct roles/transitions. In particular, owners must never set verified=true or mark their own listing approved. Validate each media field type/array size and all string lengths/types against the actual form constraints before writing exact allowlists; inspect historical documents for additional legacy fields before migration.

**Critical project alignment blocker:** the reviewed `admin/review.html`, `admin/members.html`, and `business.html` client configurations point to Firebase project `global-business-director-7b2ee`, while the proposed rules review config is intended for `gbd-rebuild`. The admin email lookup and business rules must not be rolled out to a project until the client target, rules target, and intended production environment are reconciled. No Firebase project config was changed during this audit.

Keep login email in private `users/{uid}`; do not retain it in publicly readable business records and do not create a publicly readable replacement. The admin-only reader must be validated using the actual intended project and admin UID.

**Status:** business/admin mutation inventory expanded; static review only. No client code, Firestore data, project configuration, emulator, or deployment changes.
