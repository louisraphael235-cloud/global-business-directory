# GBD Firestore Rules Readiness and Emulator Test Plan — Stage 2.9

Branch: `gbd-isolated-firebase-dec13`
Status: planning only. No rules file, emulator configuration, test source, or Firebase deployment configuration has been changed by this document.

## 1. Why a complete ruleset is not yet safe to author

A complete ruleset must be based on confirmed live/deployed rules, current client operations, representative legacy documents, and trusted admin authorization. Current blockers:

1. The complete currently deployed Firestore rules export has not been supplied or verified. The repository's existing `FIRESTORE-RULES-PROPOSAL.md` correctly records this gap.
2. The isolated project's administrator UID and secure custom-claim provisioning process have not been confirmed.
3. `reports` messaging-contact records have no matching admin inbox or agreed moderation lifecycle.
4. Shared conversation wallpaper is written on the shared conversation document, but whether wallpaper should be shared or per-user is undecided.
5. Legacy/current field drift remains for posts and user/public-profile documents.
6. Cloudinary media upload authorization is not covered by Firestore rules and still needs its own review.
7. Some call outcome semantics remain ambiguous, particularly cancelled ringing calls versus genuinely missed calls.

For these reasons, do not create a permissive catch-all ruleset or configure Firebase deployment to publish a speculative rules file.

## 2. Rule architecture to implement after blockers close

Use helper functions with narrow responsibilities:

- `signedIn()`: authenticated request.
- `isAdmin()`: trusted server-issued custom claim only; never a client-writable profile field, email string, or hard-coded client UID.
- `isConversationMember(conversationId)`: caller belongs to the existing parent conversation.
- `isTwoPartyConversation(conversationId)`: exactly two distinct participants and caller is one of them.
- `validOwnUnreadChange()`: only caller's own `unreadCounts` map key changes within the explicitly supported transitions.
- `validOwnArrayMembershipChange(field)`: only caller's UID is added/removed from a participant preference array (archive, pin, mute), preserving all other members.
- `validMessageCreate()` and separate narrowly scoped event/media alternatives: validate field allowlists, sender identity, timestamp, content bounds, media type, and reply/forward shapes.
- `validCallTransition()` and `validSignalCreate()`: validate role, participants, status transition, recipient, signal kind, payload shape/size, and immutable identity.
- Collection-specific owner/admin/public helpers for businesses, reviews, posts, reports, announcements, support, and account controls.

All unspecified paths should deny read and write. Rules must validate queries through their constraints; they are not post-query filters.

## 3. Emulator configuration plan

Before tests:

1. Add a Firestore emulator configuration to a separate test-only Firebase config or isolated branch configuration; do not wire a production deploy workflow to it.
2. Pin compatible Firebase CLI and `@firebase/rules-unit-testing` versions in a test package manifest.
3. Use the emulator only; test fixtures must be synthetic and must not import production user data.
4. Load the candidate rules explicitly into the emulator test harness.
5. Ensure test commands cannot select the production project or use the production service-account secret.
6. Keep any rules deployment target out of `firebase.json` until tests pass and the owner explicitly approves the final review.

## 4. Required test suites

### Authentication and admin boundary
- Unauthenticated requests denied on private collections.
- Signed-in non-admin cannot read or write admin queues, moderation fields, accountControls, adminActivity, directoryCategories, or draft announcements.
- Admin custom claim can perform only documented moderation actions.
- Forged `isAdmin`, email, role, or UID fields in user documents do not grant admin.
- Admin cannot bypass immutable ownership or author identity checks where not expressly authorized.

### Users and public profiles
- Owner reads and updates only allowed profile/preferences fields.
- User cannot change UID/document identity or another user's profile.
- Public profile reads expose only intended public documents/fields according to application architecture.
- Legacy aliases and new canonical fields are tested explicitly.
- Block-list updates affect only the owner's own list and enforce agreed size/type bounds.

### Businesses and reviews
- Owner creates a listing with `ownerId == auth.uid`.
- Owner edits only approved editable profile fields.
- Owner cannot change ownerId, listing status, verification status, verified flag, or moderation metadata.
- Public users read only approved businesses and approved reviews.
- Review create requires authenticated reviewer identity, rating 1–5, bounded comment, pending status, and deterministic document ID policy.
- Reviewer cannot approve/reject own review.
- Admin can perform only allowed business/review status transitions.

### Posts and community
- Post create binds author UID to auth.uid.
- Author may edit/delete only allowed own post fields.
- Like/repost/comment identity cannot be spoofed.
- Community post public read requires published status.
- Community report author cannot set status, reviewer, or reviewed timestamp.
- Admin can move community report through approved status transitions only.

### Conversations and messages
- Only the two actual participants can read conversation and subcollection messages.
- Conversation identity, participants, business/customer/owner fields remain immutable after creation.
- Caller can change only their own unread count.
- Archive, pin, and mute can add/remove only caller's own UID, never another participant's UID.
- Typing state can add/remove only caller's UID.
- Last-message preview and timestamp updates must be tied to a valid message write in the same atomic batch.
- Shared wallpaper writes remain denied until ownership decision is recorded.
- Message create validates senderId, createdAt, text/media fields, and exact allowlist.
- Edit/delete-for-everyone allowed only to original sender and only for approved fields.
- savedBy, deliveredTo, and readBy mutations affect only caller's own UID.
- Message report create is tied to an actual conversation participant and other participant; client cannot read/update/delete reports.
- Forwarding creates a new message with authenticated sender identity and does not mutate source message.

### Calls and signaling
- Caller/callee roles and participant lists are exact and immutable.
- Only documented ringing → accepted/rejected/ended and accepted → ended transitions are permitted.
- No client may set arbitrary call status or rewrite peer identity.
- Signaling sender must equal auth.uid; recipient must be the other participant; kind must be allowlisted.
- Payload type/size and ICE/session-description shape are bounded.
- Deny signals from nonparticipants, spoofed senders, unexpected recipients, unknown kinds, and oversized payloads.
- Missed-call event validation must distinguish genuine missed calls from cancellation before it is considered complete.

### Admin/support/reporting
- Member can create only their own constrained support request.
- Member cannot read all support requests or alter admin notes/status/reply history.
- Admin can update only defined support fields and append bounded reply history.
- accountControls writes require trusted admin claim; member cannot disable/reactivate accounts.
- adminActivity creation binds adminUid to auth.uid and requires admin claim.
- Messaging `reports` admin read/update remains disabled until an admin triage workflow and status vocabulary are approved.

### Announcements and categories
- Public reads only published announcements if public UI requires them.
- Draft announcements and category management are admin-only.
- Admin create/update/delete field allowlists are explicit.

## 5. Negative and regression testing

For every allowed operation, include at least one corresponding denial test for:
- unauthenticated actor;
- wrong owner/participant;
- forged UID or role;
- extra unexpected fields;
- invalid field type or excessive length;
- immutable-field mutation;
- invalid status transition;
- cross-user array/map mutation;
- query missing required constraints;
- batch where one write violates policy.

Also test legacy and new document fixtures, missing optional fields, and documents with extra historical fields. Tests must assert both expected allows and expected denials.

## 6. Acceptance criteria

Rules are not ready for deployment until:

- all blockers in section 1 are closed or explicitly designed as deny-only;
- rules compile in the Firestore emulator;
- all positive and negative tests pass;
- query tests reflect the actual client queries;
- a diff review confirms no broad participant/admin wildcard permissions;
- the isolated branch's deployment workflow cannot target production;
- owner reviews the final rules and test output and explicitly approves any deployment.

No emulator tests have been run. This document is a test plan, not evidence of test success.
