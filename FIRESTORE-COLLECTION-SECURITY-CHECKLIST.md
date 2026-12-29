# Firestore Collection Security Checklist — Review Branch

**Repository:** `louisraphael235-cloud/global-business-directory`  
**Branch:** `review/approved-home-feed-message-design-dec28`  
**Status:** Static source audit checklist; not a deployment approval.

This checklist consolidates the writer and reader paths documented in `FIRESTORE-RULES-FINDINGS.md`. It is an audit aid, not a claim that the current rules have passed tests. Permissions below are recommended minimums based on the inspected client behavior. Where a path or schema is not fully traced, keep access denied until it is verified.

## 1. Global security gates

- [ ] Every private read and every write requires authentication.
- [ ] Admin authority is enforced in Firestore rules, not only by client-side UID checks or hidden Admin pages.
- [ ] Admin UID / custom-claim strategy is verified against the intended Firebase project.
- [ ] All writes validate exact allowed fields, field types, lengths, enums, ownership and immutable identity fields.
- [ ] Client timestamps use server timestamps and are checked against `request.time` where appropriate.
- [ ] No client can grant itself approval, verification, admin status, or another user's identity.
- [ ] Queries used by the UI are compatible with the rules; rules are not filters.
- [ ] Emulator tests cover allowed and denied operations before any production release.

## 2. Collection-by-collection checklist

### `users/{uid}`
**Observed use:** private account/profile data, registration details, block list and user email. Settings/profile writers update the signed-in user's document; Admin member screens read user records for administrative review.

**Minimum policy**
- [ ] Owner may read and update only their own private user document.
- [ ] Admin may read only where a documented Admin workflow requires it.
- [ ] Owner updates are field-allowlisted; immutable account identifiers, role/admin flags, moderation controls and verification state cannot be client-edited.
- [ ] `blockedUsers` changes are owner-only, type/size validated, and cannot mutate another user's document.
- [ ] Login email and residential address remain private; do not copy them into public profile/business documents.

**Open:** inventory every user-document writer and exact changed-key set before finalizing the allowlist.

### `publicProfiles/{uid}`
**Observed use:** public member identity and profile card data; read by public member pages, home/feed, messaging and directories. Registration/profile/settings writers create or update basic public identity fields.

**Minimum policy**
- [ ] Reads match the intended logged-out/public discovery behavior; verify whether anonymous reads are actually required.
- [ ] Only the profile owner may write their own public projection.
- [ ] Public projection writes are allowlisted to fields intended to be public.
- [ ] Do not store private email, phone, residential address or other private profile fields here.
- [ ] Do not rely on Firestore rules to hide individual fields inside a readable document.

**Open:** expanded profile editor writer and complete field mapping are not yet confirmed.

### `friendsProfiles/{uid}`
**Observed use:** intended friends-only profile projection; owner/mutual-friend read model described in the audit.

**Minimum policy**
- [ ] Owner and verified mutual friends only may read.
- [ ] Owner-only writes.
- [ ] Document contains only fields designated friends-visible.
- [ ] Verify friendship relationship source and mutuality logic before enabling reads.

**Open:** exact writer and full schema not located. Keep denied until verified.

### `businesses/{businessId}`
**Observed use:** business creation/editing, public approved listings, Admin listing review and verification review, business media and follows.

**Minimum policy**
- [ ] Public users read only approved/public business records as required by the actual page; pending/rejected records are owner/Admin-only.
- [ ] Owner create binds `ownerId` to auth.uid and validates exact create schema.
- [ ] Owner edits are limited to their own business and an explicit field allowlist.
- [ ] Important listing edits may return an approved listing to pending only when reviewed business fields actually change.
- [ ] Owner cannot set `verified=true`, approve/reject a listing, or approve their own verification.
- [ ] Admin-only listing and verification decisions validate exact status transitions and audit fields.
- [ ] Verification approval and payment are separate gates; payment alone must never grant a badge.
- [ ] Media fields and URLs are validated; owners cannot overwrite ownership or moderation fields.
- [ ] Do not remove legacy `ownerEmail` until both create writers and both Admin review uses have been migrated.

**Open/blocker:** `member.html` and `businesses.html` both write `ownerEmail`; `admin/review.html` reads it in listing and verification review. Migrate those readers/writers before privacy cleanup.

### `follows/{followId}`
**Observed use:** user follows from `public-member.html`; business follows from `business.html`; notifications derive business-follow events from this collection.

**Minimum policy**
- [ ] Create requires auth.uid == followerId.
- [ ] User follow ID must match `{uid}_user_{targetUid}`; targetType must be `user`; no self-follow.
- [ ] Business follow ID must match `{uid}_business_{businessId}`; targetType must be `business`; target must exist; business owner cannot follow own business.
- [ ] Create validates exact fields and server timestamp.
- [ ] Delete only by the same follower; no arbitrary updates.
- [ ] Reads are limited to the visibility needed by profile, connection, notification and directory screens.

### `posts/{postId}`
**Observed use:** personal and business posts, likes array, comments and repost subcollections; home/feed and notifications read these records.

**Minimum policy**
- [ ] Reads follow actual feed visibility requirements.
- [ ] Personal post create binds authorId to auth.uid and validates personal-post schema.
- [ ] Business post create binds authorId to auth.uid and businessId to a business owned by auth.uid with permitted status.
- [ ] Personal/business author branches are explicit; clients cannot claim another business or member identity.
- [ ] Media counts, media types, URL constraints, text length and location fields are validated.
- [ ] Like updates may add/remove only auth.uid; cannot replace or alter other users' likes.
- [ ] Owner/admin deletion and any edit path are narrowly scoped.

### `posts/{postId}/comments/{commentId}`
**Observed use:** `home.html` creates comments with authorId, authorName, authorPhoto, text and createdAt.

**Minimum policy**
- [ ] Read access matches parent post visibility.
- [ ] Create requires authorId == auth.uid and exact allowed fields.
- [ ] Validate text length and server timestamp.
- [ ] Edit/delete only by comment owner or Admin, with explicit changed-key restrictions.
- [ ] Parent post must exist and be readable/commentable.

### `posts/{postId}/reposts/{uid}`
**Observed use:** `home.html` creates/deletes repost documents keyed by current UID.

**Minimum policy**
- [ ] Document ID equals auth.uid.
- [ ] authorId equals auth.uid.
- [ ] Exact schema and timestamp validated.
- [ ] Delete only by the same user; no arbitrary updates.
- [ ] Parent post exists and is visible to the user.

### `communityPosts/{postId}`
**Observed use:** community feed loads before login; authenticated users create published posts; owner deletes; Admin community page reads/deletes.

**Minimum policy**
- [ ] Anonymous read only if confirmed by the actual logged-out feed requirement; otherwise signed-in read.
- [ ] Create requires userId == auth.uid, status == published, exact fields and text length <= 2,000.
- [ ] Owner may delete own post; Admin may moderate/delete.
- [ ] Client cannot set moderation outcome or impersonate author.
- [ ] Verify whether any update/edit path exists before permitting updates.

### `communityReports/{reportId}`
**Observed use:** home/community clients create reports; Admin community page reads and updates moderation status.

**Minimum policy**
- [ ] ReporterId == auth.uid; status starts as pending.
- [ ] Exact schema, reason and referenced post validated.
- [ ] Members cannot read the report queue or update review fields.
- [ ] Admin-only read and status transitions: pending, reviewing, resolved, dismissed.
- [ ] reviewedAt/reviewedBy are Admin-controlled.

### `supportReports/{reportId}`
**Observed use:** settings page creates support reports; Admin review reads and updates status/adminNote/replyHistory.

**Minimum policy**
- [ ] Authenticated settings-page reports require reporterUid == auth.uid and validated contact/category/subject/message fields.
- [ ] Public contact form also writes supportReports as a separate guest schema: reporterUid="", contactEmail, category, subject, message (UI max 3,000), relatedBusiness, createdAt and status="New". Allow only this exact guest create shape with strict validation; guest reads/updates/deletes remain denied.
- [ ] Reporter cannot read or edit the report after submission unless a verified product requirement is introduced.
- [ ] Admin-only read and moderation updates.
- [ ] Admin updates are allowlisted to status, adminNote, updatedAt and validated replyHistory entries.
- [ ] Account closure side effects are separately secured through accountControls.

### `reports/{reportId}` (messaging-contact reports)
**Observed use:** `messages.html` creates type=messaging_contact reports with reportedUserId, reporterId, conversationId, reason (<= 1,000 chars), status=new and createdAt.

**Minimum policy**
- [ ] Authenticated reporter may create only their own valid report.
- [ ] Reporter cannot report self.
- [ ] Validate that reporter and reported user are participants in the referenced conversation.
- [ ] Client reads, updates and deletes denied.
- [ ] Admin read/moderation remains denied until a verified Admin queue and status workflow exist.

**Open/product gap:** no reader or moderation queue was found in the inspected Admin pages.

### `conversations/{conversationId}`
**Observed use:** business and member conversations; message preview/unread counts, typing, read/delivery receipts, block checks, chat wallpaper and inbox flags.

**Minimum policy**
- [ ] Reads require conversation membership.
- [ ] Create validates one of the two observed deterministic schemas: business `{businessId}_{customerUid}` or member `member_{sortedUid1}_{sortedUid2}`.
- [ ] Participant identities, owner/customer relationship, no-self-conversation and document ID are checked.
- [ ] Participant updates are restricted by changed-key branch: preview, own unread counter, own typing entry, own receipt, own wallpaper.
- [ ] Participants cannot rewrite participant arrays, owner/customer identities, creation fields or unrelated metadata.
- [ ] `pinnedBy` and `archivedBy` remain denied until their writers and exact schemas are found.

### `conversations/{conversationId}/messages/{messageId}`
**Observed use:** message send, edit, delete-for-everyone, delete-for-me, delivery/read receipts, call-event records; inbox queries savedBy.

**Minimum policy**
- [ ] Read requires parent conversation membership.
- [ ] Create requires senderId == auth.uid and membership; exact message/media schema and lengths validated.
- [ ] Sender edit only changes text/edited/editedAt on eligible non-deleted messages.
- [ ] Delete-for-everyone only by sender and only exact deletion fields.
- [ ] Delete-for-me only sets the caller's own `hiddenFor.{uid}` key.
- [ ] Read/delivery receipts may add only the caller's own UID; never remove or alter another user's receipt.
- [ ] Call-event messages use a separate schema branch tied to a real call and correct participant/audience.
- [ ] Do not permit save, forward or reactions until actual writers and payload schemas are located.

**Confirmed integration mismatch:** the client writes missed-call events, but the review rules intentionally deny client-authored missed classification. Migrate this to trusted backend logic or redesign the client flow; do not weaken the rule to conceal the mismatch.

### `reviews/{reviewId}`
**Observed use:** signed-in members submit pending business reviews; the public directory reads approved reviews; Admin review approves or rejects pending records.

**Minimum policy**
- [ ] Public reads only approved reviews; Admin reads pending queue.
- [ ] Create requires userId and reviewerId == auth.uid, deterministic ID `{businessId}_{uid}`, existing business and exact schema.
- [ ] Validate rating 1–5, comment length (UI minimum 10), status=pending and server timestamp.
- [ ] Reviewer cannot approve, reject, edit or delete their review; Admin alone may transition pending to approved/rejected.
- [ ] Do not allow arbitrary updates or client-selected reviewer identity.

### `calls/{callId}`
**Observed use:** client creates calls with caller/callee, two participants, voice/video type, ringing status and timestamps; participants update status.

**Minimum policy**
- [ ] Create binds callerId to auth.uid; callee is another user and both are members of referenced conversation.
- [ ] participants is exactly the caller/callee pair.
- [ ] callType/status enums and timestamps validated.
- [ ] Only participants may read.
- [ ] Status transitions are participant- and state-specific; the callee may reject a ringing call from the shared incoming-call alert; identity and participant fields immutable.
- [ ] Missed classification is written by trusted backend, not client.

### `calls/{callId}/signaling/{signalId}`
**Observed use:** fixed offer/answer IDs and generated video-upgrade offer/answer records.

**Minimum policy**
- [ ] Only call participants may read.
- [ ] Create requires senderId == auth.uid and recipientId is the other participant.
- [ ] kind is restricted to observed offer/answer/upgrade-offer/upgrade-answer values.
- [ ] Payload and timestamp validated; no unrelated users may inject signaling.
- [ ] Updates/deletes denied unless a verified client operation requires them.

### `accountControls/{uid}`
**Observed use:** Admin review creates/merges account closure controls.

**Minimum policy**
- [ ] User may read only their own control status if the UI requires it.
- [ ] Only Admin or trusted backend may create/update controls.
- [ ] Members cannot change their own suspension/closure state or Admin decisions.
- [ ] Exact control schema and allowed transitions validated.

### `directoryCategories/{categoryId}`
**Observed use:** Admin settings reads, creates, edits and deletes directory categories with name, description and timestamps.

**Minimum policy**
- [ ] All reads and writes Admin-only unless a separately verified public category reader needs read-only access.
- [ ] Validate name <= 60 characters and description <= 180 characters.
- [ ] Create/update timestamps are server-controlled; members cannot create, edit or delete categories.

### `siteAnnouncements/{announcementId}`
**Observed use:** Admin settings creates draft/published announcements, toggles publication status and deletes records.

**Minimum policy**
- [ ] All writes and draft reads Admin-only.
- [ ] Public reads, if needed, must be limited to published announcements and confirmed against the actual public reader.
- [ ] Validate title <= 100 characters, message <= 1,500 characters, status in draft/published and server timestamps.
- [ ] createdBy is informational only; authorization must come from rules, not the email field.

### `adminActivity/{activityId}`
**Observed use:** Admin review appends action/details/adminEmail/adminUid/createdAt; logging failure is caught by client.

**Minimum policy**
- [ ] Admin-only read.
- [ ] Admin-only append from verified Admin clients; bind adminUid to auth.uid.
- [ ] Prefer trusted backend writes; if client writes remain, require Admin and bind adminUid to auth.uid.
- [ ] Validate action/details lengths and timestamp; clients cannot edit/delete existing audit records.
- [ ] Do not treat client-side logs as tamper-proof audit evidence.

## 3. Collections and features not yet verified

| Collection / feature | Current evidence | Safe interim stance |
|---|---|---|
| `notifications` | Inspected notification read-state is localStorage-derived; no Firestore notification writer found in that path. | Do not grant writes based on UI-derived notifications. Verify other writers before rules. |
| `savedBy` message state | Query exists; no writer found. | Deny client mutation until writer/schema is found. |
| `pinnedBy` / `archivedBy` | Read by inbox; no writer found in inspected messages writes. | Deny client mutation until writer/schema is found. |
| Message forwarding | Menu advertises action; no writer found. | Do not grant write permission yet. |
| Message reactions | No writer or schema found. | Do not grant write permission yet. |
| `friendsProfiles` expanded fields | Read model described, full writer/schema not found. | Keep denied until writer and relationship checks are verified. |
| Presence / typing outside conversations | `presence.js` had no Firestore writes in the inspected pass; typing in conversations is confirmed. | Do not infer a separate presence collection schema. |

## 4. Cross-project and release blockers

- [ ] Resolve which Firebase project is authoritative. Older client files and `.firebaserc` still point to `global-business-director-7b2ee`; the newer project is `gbd-rebuild`.
- [ ] Confirm every page's Firebase app configuration and environment before emulator or live testing.
- [ ] `firebase.json` currently declares Realtime Database rules and Hosting, but no Firestore rules mapping was observed.
- [ ] Review config `firebase.review.json` is standalone and not wired into production config.
- [ ] Keep production rules and deployment untouched until explicit release approval.
- [ ] Run Firestore Emulator tests for every allow/deny item above after project/config reconciliation.
- [ ] Perform query compatibility tests and privacy checks, including attempts to read other users' private fields.
- [ ] Resolve missed-call client/backend mismatch and messaging-report Admin queue gap.
- [ ] Complete a repository-wide writer inventory for any remaining collections before finalizing rules.

## 5. Checkpoint

**Completed in this step:** consolidated the currently documented Firestore collection and feature paths into a single checklist, with minimum access rules, unresolved items and safe interim deny guidance.

**Still unfinished:** repository-wide writer completeness check; exact comparison against every rule block; Firebase project/config reconciliation; Emulator tests; remediation of identified UI/backend gaps.

**Next task:** continue repository-wide searches for Firestore collection writes and compare the results against this inventory. No rules deployment or production change is authorized by this checklist.


## 6. Additional audit findings added after checklist creation

- `admin/settings.html` revealed two additional collections: `directoryCategories` and `siteAnnouncements`; their minimum permissions are documented above.
- `admin/activity.html` and `admin/settings.html` both append `adminActivity` records.
- `admin/settings.html` uses a hardcoded client-side Admin UID gate and still points to the old Firebase project. Neither fact replaces server-side rules authorization; the project mismatch remains a release blocker.
- Repository-wide writer inventory is still in progress. The GitHub code-search endpoint returned no matches for the generic SDK search strings in this pass, so this continuation used direct branch file inspection instead. This is not proof that no other writers exist.


## 7. Additional confirmed writers from the next source pass

- `index.html` creates deterministic `reviews/{businessId}_{uid}` records with status=pending; `admin/review.html` reads pending reviews and approves/rejects them. The public directory queries only approved reviews.
- `auth-guard.js` lets the incoming-call recipient reject a ringing call by updating `calls/{callId}` status to rejected and updatedAt.
- `contact.html` is a public/guest supportReports writer, distinct from the authenticated settings form. Its reporterUid is an empty string for guest submissions and its status is `New`; the guest path needs a narrowly validated create branch, not broad anonymous collection access.
- These are static source findings. The inventory is still not complete until every remaining page and nested writer is checked.


## 8. Proposed-rules gap review (static; not yet applied)

**High priority**
- [ ] Tighten `reviews` create: exact fields, deterministic `{businessId}_{uid}` ID, existing business, rating 1–5, comment length/type and `createdAt == request.time`; Admin may transition only pending to approved/rejected.
- [ ] Fix profile privacy architecture: current `publicProfiles` allows sensitive profile fields to be read by all active users without checking `users.profileVisibility`; Firestore rules cannot hide selected fields inside a document. Split public/friends/private projections or use a trusted projection writer.
- [ ] Bind `friendsProfiles` fields to friends visibility; current owner write rule does not enforce visibility selections.
- [ ] Resolve guest `contact.html` report: current supportReports create rule requires active login, so the signed-out contact form will be denied. Add a narrow guest create branch or require sign-in in UI.
- [ ] Tighten business create exact schema, field types, timestamps and initial verification fields; currently only ownerId and pending status are checked.

**Medium priority**
- [ ] Add `favorites` to collection inventory; current rules allow broad owner writes but no writer was confirmed. Keep denied until schema is verified.
- [ ] Verify `communityPosts.savedBy` writer before enabling its update branch.
- [ ] Validate communityReports post existence and postOwnerId relationship; bound reporterName.
- [ ] Add exact schema and field length/status/timestamp checks to directoryCategories, siteAnnouncements and adminActivity.
- [ ] Validate supportReports replyHistory nested entries, or move reply writes to trusted backend.
- [ ] Require endedAt == request.time on every call transition to ended; ensure caller/callee transition branches are explicit.
- [ ] Review unreadCounts: prevent clients from incrementing another participant's unread counter; use trusted backend for the other participant's count where possible.
- [ ] Prevent a business owner from following their own business in follows create rule.
- [ ] Confirm whether directoryCategories needs signed-in reads or public read access.

These are audit findings only. Do not treat the review rules as approved or deployable until fixes, exact writer checks and Emulator tests are complete.

- [ ] **Public discovery blocker:** current `isActiveUser()` requires login, so logged-out visitors cannot read approved businesses/reviews or public feed/profile content. Define the safe anonymous-readable collections/projections needed by the public landing page and allow only approved/public records; do not expose pending or private records.
