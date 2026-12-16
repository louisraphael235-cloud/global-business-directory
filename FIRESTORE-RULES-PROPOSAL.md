# Firestore rules correction proposal (review only)

**Status:** exact deployed rules text supplied by the project owner; this document records the proposed narrow changes.  
**Production impact:** none. No Firebase rules have been published.  
**Deployment boundary:** keep the rules file out of Firebase deployment configuration until emulator tests and owner approval are complete.

## Source received

The complete Firestore rules text was supplied in chat. It includes account controls, businesses, users, public profiles, usernames, reviews, favorites, support reports, posts, follows, conversations, messages, reports, calls/signaling, directory categories, announcements, admin activity, and a default deny. Preserve all of those match blocks and existing restrictions when preparing the complete corrected file. Do not reconstruct or replace unrelated policies.

## Finding 1 — mark-unread is denied

The current `validUnreadCountsChange()` accepts:
- an increment of exactly one for the other participant; or
- a change to the signed-in user's own unread count where the new value is zero.

It does not allow the current participant to mark their own count from zero to one.

Add this as a third OR branch inside the existing helper, preserving both current branches and all surrounding participant/map/key checks:

```firestore
|| (
  request.resource.data.get('unreadCounts', {}).diff(
    resource.data.get('unreadCounts', {})
  ).affectedKeys().hasOnly([request.auth.uid])
  && resource.data.get('unreadCounts', {}).get(request.auth.uid, 0) == 0
  && request.resource.data.get('unreadCounts', {}).get(request.auth.uid, 0) == 1
)
```

This permits only the signed-in participant's own 0-to-1 transition. It does not permit arbitrary positive values or changes to the other participant's count. The existing clear-to-zero branch remains unchanged.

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

## Finding 3 — per-user “Delete for me” requires a narrowly scoped message update

The review-branch client now stores the current user's hide choice on the message as a map entry:

```js
{ ["hiddenFor." + request.auth.uid]: true }
```

The chat listener omits a message only when `hiddenFor[me.uid] == true`. The other participant's copy remains visible. The bulk “Delete for me” action uses the same per-user map field. “Delete for everyone” remains the existing sender-only tombstone action.

Add the following as another OR alternative to the existing message `allow update` expression. Keep all existing update alternatives and the surrounding conversation-member requirement intact:

```firestore
|| (
  request.resource.data.diff(resource.data).affectedKeys().hasOnly(['hiddenFor'])
  && request.resource.data.get('hiddenFor', {}).diff(
    resource.data.get('hiddenFor', {})
  ).affectedKeys().hasOnly([request.auth.uid])
  && request.resource.data.get('hiddenFor', {}).get(request.auth.uid, false) == true
  && resource.data.get('hiddenFor', {}).get(request.auth.uid, false) != true
)
```

This permits a participant to add only their own UID with value `true`; it does not permit changing another person's hide flag, removing an existing flag, editing message content through this branch, or changing any other top-level field. Do not add a new subcollection or broaden read access.

### Required tests for this branch

- Participant A can set only `hiddenFor.A = true`; participant B can still read and render the message.
- Participant B can independently set `hiddenFor.B = true`; A's existing hide flag remains unchanged.
- Reopening or refreshing each user's chat keeps their own hidden message hidden.
- Deny setting another UID's flag, setting the value to false, removing a flag, changing message text in the same update, or changing any other field alongside `hiddenFor`.
- Verify both single-message and bulk “Delete for me” actions for text, image, and voice messages.
- Verify “Delete for everyone” still follows the existing sender-only tombstone rule and remains visible as the deleted-message notice to both participants.


## Finding 4 — member profile visibility is not enforced

The Settings page stores `preferences.profileVisible` in the private `users/{uid}` document, but the review branch's Discover page previously queried all `publicProfiles` without a visibility filter. The profile page also reads a selected public profile directly. A UI-only filter is not sufficient: Firestore rules must prevent a signed-in member from reading a profile whose `discoverable` field is not exactly `true`.

### Review-branch client changes

The review branch now:
- Writes `publicProfiles/{uid}.discoverable` when the member changes the visibility setting.
- Keeps `discoverable: false` when a hidden member edits their display name or profile.
- Makes profile synchronization respect `users/{uid}.preferences.profileVisible`.
- Queries Discover with `where("discoverable", "==", true)`.
- Checks `discoverable === true` before rendering a direct public profile.
- Treats older public-profile documents with no `discoverable` field as not discoverable until the owner explicitly enables visibility.

### Required Firestore rules change (not deployed)

Preserve the existing `publicProfiles/{userId}` match block and its current owner/admin write restrictions. Narrow reads so:
- An authenticated owner can read their own profile document even when it is private.
- An administrator can read profiles according to the existing admin policy.
- Other signed-in members can read a profile only when `resource.data.discoverable == true`.
- Collection queries by ordinary members are allowed only when they constrain `discoverable == true`; the client query now includes this exact equality filter.
- A profile owner may set `discoverable` to a boolean while retaining all existing field validation and ownership checks. Do not let a non-owner set or change this field.

Firestore rules do not filter query results. The Discover query must include the visibility constraint, and the rule must require the same constraint for list access. Direct document reads must also be restricted; otherwise a hidden profile can still be opened by guessing its document ID.

### Required emulator tests

- Owner can read their own profile whether discoverable is true or false.
- Another signed-in member can read a profile with `discoverable == true`.
- Another signed-in member cannot get a profile with `discoverable == false`, a missing field, or a non-boolean value.
- A query constrained to `discoverable == true` succeeds for ordinary members.
- An unfiltered query of `publicProfiles` fails for ordinary members.
- Non-owner attempts to change `discoverable` fail.
- Owner can turn visibility off, and the profile immediately disappears from Discover and direct profile links.
- Owner can turn visibility back on, and the profile becomes discoverable again.
- Editing a private profile's name, photo, cover, or bio does not republish it.

**Release blocker:** the current Firebase Console Firestore rules have not been changed or emulator-tested for this visibility policy. Do not deploy the client privacy changes until the matching rule restrictions are added and tested.

## Finding 5 — rejected business listings cannot be resubmitted by their owner

The current business owner portal tells rejected owners to edit their listing before resubmitting, but its edit handler updates business details without changing `status`. The existing Firestore business-owner update policy (previously supplied by the project owner) requires `request.resource.data.status == resource.data.status`, while administrator status changes are limited to `approved` or `rejected`. Therefore, simply changing the client to write `status: "pending"` would be rejected by the current rules.

**Required coordinated correction before enabling resubmission:**

- Permit an authenticated business owner to change only `status` from `rejected` to `pending`, while keeping `ownerId` unchanged.
- Keep all existing owner field restrictions and validation for business details, photos, and verification requests.
- Keep administrators as the only actors who can approve or reject listings.
- In the owner portal, when saving edits to a rejected listing, submit the updated details and the `rejected` → `pending` transition together; show a clear “Resubmitted for review” message only after Firestore confirms the write.
- Test that owners cannot approve their own listings, change another owner's listing, or move an approved listing back to pending.

**Release blocker:** do not enable the client resubmission transition until the exact production Firestore rules have been updated and tested. The full live rules are not stored in this repository, and this proposal does not deploy or change Firebase rules.

## Finding 6 — account closure is a support request, not an automated deletion workflow

The Settings page currently submits an account-closure request to `supportReports`. It explicitly tells the member that the account remains active until support verifies the request and an administrator blocks access. It also states that permanent Firebase Authentication identity deletion is not automated. The current client does not call `deleteUser` and does not delete the member's posts, photos, chats, reviews, or business listings. This is safer than a client-side destructive delete, but it does not yet fulfill the requested end-to-end account-closure behavior.

### Required secure backend workflow (not implemented or deployed)

- Keep the existing support-request step, but ensure only the signed-in requester can create a request for their own UID. The request must not let a client choose an arbitrary `reporterUid`, mark itself verified, or set its own processing status.
- After identity verification, use an authenticated administrator-only server function (or another trusted server process) to set `accountControls/{uid}.status` to the blocked/disabled value used by the live rules. Do not rely on hiding pages or a client-side flag for access revocation.
- Enforce the disabled-account check in Firestore and Realtime Database rules, and in every callable/HTTP backend that accepts Firebase ID tokens. Revoke refresh tokens and disable/delete the Firebase Authentication identity only through trusted Admin SDK code after the access-blocking step succeeds.
- Preserve shared posts, comments, messages, call records, reviews, business listings, and uploaded media. Remove or anonymize private profile/account data only under a documented retention policy. Do not cascade-delete shared records just because their author closes an account.
- Make processing idempotent, log administrator actions, and expose a clear request state (submitted, identity verified, access blocked, identity disabled, completed/retained-data review).

### Required tests before release

- A member can submit a closure request only for their own UID; another UID cannot be supplied or spoofed.
- A normal member cannot mark a request verified/completed or change another member's `accountControls` document.
- An administrator can block an account through the trusted backend; the blocked member is denied protected Firestore and Realtime Database access and protected server endpoints.
- A blocked member cannot regain access by refreshing a token, opening a cached protected page, or using a second device.
- The Auth identity is disabled/revoked only after the block is confirmed; retries do not duplicate destructive actions.
- Shared posts, photos, chats, reviews, business records, and conversation history remain available according to the retention policy after closure.
- An administrator cannot accidentally delete shared content while processing a closure request.

**Release blocker:** the client currently provides request submission only. The trusted account-closure backend, exact production rules, token revocation behavior, and preservation tests are not present in this repository and have not been verified. Do not advertise account deletion as complete, and do not replace the current request flow with client-side `deleteUser` or bulk document deletion.

## Finding 7 — protected-page access depends on server-side account controls

The review-branch account page verifies Firebase's current authentication state and checks email verification for email/password accounts. Protected pages such as Settings, Home, and Profile redirect unauthenticated visitors to the account page. These are useful client-side gates, but they do not by themselves prove that a suspended account is blocked: the exact live Firestore/Realtime Database rules and any backend endpoint checks are not stored in this repository for independent verification. The account page's post-login destination is constrained to the same origin, which avoids accepting an external redirect URL.

### Required verification

- Confirm the live Firestore rules apply the active-account predicate to every protected collection and subcollection, including reads, queries, creates, updates, and deletes.
- Confirm the live Realtime Database rules apply the same account status policy to presence and call signalling.
- Confirm administrator account-control changes take effect for existing sessions and refresh-token renewal, not just new page loads.
- Test email/password and Google sign-in for active, unverified, disabled, and deleted identities. Ensure an unverified email account is signed out and cannot continue into protected pages.
- Test protected page direct links and browser back navigation after sign-out, while recognizing that client redirects are not a substitute for Firestore rules.

**Release blocker:** client-side redirects and static checks do not establish that disabled accounts are denied by the live backend. Verify the exact deployed rules and account-control implementation before production release.

## Finding 8 — administrator account controls rely on client-side identity checks and need verified rule enforcement

The administrator Account Management page lists member/business accounts and writes `accountControls/{uid}` directly from the browser using `setDoc`. The page checks a hard-coded administrator UID before showing the controls and prevents the administrator from disabling their own account. These are useful interface safeguards, but the hard-coded UID check in JavaScript is not a security boundary. Anyone can inspect or call the Firestore API outside this page; the deployed Firestore rules must independently enforce administrator-only reads and writes.

The support-inbox account-closure action also writes `accountControls/{uid}` directly from the browser, then updates the support report. If the first write succeeds and the second fails, the account may already be blocked while the report still appears unresolved. The general Account Management action does not write an audit-history record in its own handler, although it records `disabledBy` and timestamps in the control document. The support-inbox path attempts to log an activity entry after both writes.

### Required rule and workflow safeguards (not verified against production)

- Require `isAdmin()` in Firestore rules for every read/list/create/update/delete operation on `accountControls`. Do not rely on the administrator page's JavaScript check.
- Restrict each control document to a valid target UID and a strict schema: allowed status values only, bounded reason text, server timestamps, and an authenticated administrator UID for `disabledBy`. A normal member must never create, modify, or read another member's control record.
- Ensure every protected collection and subcollection checks the target account's active status. Cover queries, direct document reads, writes, nested messages/calls, and any callable/HTTP services; a page redirect is insufficient.
- Decide and test whether disabling an account also revokes existing sessions/tokens. If Firestore/RTDB rules are the enforcement point, prove that existing sessions immediately lose access. If trusted token revocation or Auth disablement is required, implement it server-side and preserve shared data.
- Make account disable/restore and closure-request processing atomic or safely idempotent. A partial failure must be detectable and safely retryable; the report must not falsely imply completion.
- Record every disable/restore action in an append-only administrator audit trail, including target UID, prior status, new status, reason, actor UID, and server timestamp. Prevent clients from editing or deleting historical audit entries.
- Keep the self-protection check in the UI, and also deny an administrator from disabling the designated primary administrator in Firestore rules or trusted backend logic.
- Avoid presenting business listing rows as separate accounts when several listings belong to one owner; the action must clearly identify that it affects the owner account and all of that owner's listings.

### Required tests before release

- A non-admin cannot list, read, create, update, or delete any `accountControls` document, including their own.
- A non-admin cannot disable another user by calling Firestore directly or changing browser code.
- An administrator can disable and restore an ordinary member, but cannot disable the designated primary administrator.
- A disabled member is denied protected reads and writes immediately from an already-open session and from a second device.
- A failed report update after a successful account block is recoverable and does not produce a misleading “completed” state.
- Every successful disable/restore operation produces exactly one immutable audit entry; failed operations do not claim success.
- Shared content and business listings remain intact and are not deleted by a status change.

**Release blocker:** the repository contains client-side admin checks and direct account-control writes, but the exact deployed Firestore rules and enforcement behavior have not been verified. Do not assume the administrator UI protects the underlying data. Do not deploy account-management changes until the live rules and emulator tests prove the restrictions above.

## Finding 9 — community reporting and moderation need abuse controls and stronger audit guarantees

The review-branch community page lets signed-in members report a published post by creating a `communityReports` document with the post ID, reported member UID, reporter UID/name, free-text reason, pending status, and server timestamp. The form limits the reason to 300 characters in the client, but it does not visibly constrain the reason to a controlled category, prevent repeated reports by the same member, or rate-limit report creation. Client-side limits are not security controls; the Firestore rules must validate the submitted document and bind the reporter UID to `request.auth.uid`.

The private `admin/community.html` workspace loads all `communityPosts` and `communityReports`, lets the designated administrator permanently delete a post, and lets the administrator change a report to pending, reviewing, resolved, or dismissed. The report record stores review timestamp and reviewer UID. The admin page has a hard-coded UID check and also loads the shared admin guard, but neither client-side check replaces Firestore authorization.

The community page inspected contains no comment-rendering, comment-reporting, or comment-moderation workflow. Do not describe comment moderation as implemented until a real feature and its matching security rules exist.

### Required Firestore and workflow safeguards (not verified against production)

- Permit report creation only for an authenticated, active member. Require `reporterId == request.auth.uid`, a valid existing target post, a valid target owner UID matching that post, a bounded reason/category, server timestamp, and an initial status of `pending`. Reject client-supplied review fields, reviewer UID, or resolved/dismissed status.
- Add abuse controls that do not rely only on the UI: prevent duplicate active reports by the same reporter for the same target, and introduce a server-enforced rate limit or trusted submission endpoint. Define how repeat or malicious reports are handled.
- Restrict report reads to administrators and restrict report status/review-field updates to administrators. Validate allowed status transitions and reviewer identity. Ordinary members must not list or read other members' reports unless an explicitly designed private status view is added.
- Restrict community post deletion and moderation status changes to administrators through Firestore rules or a trusted backend. If member self-deletion remains supported, constrain it to the author's own post and preserve the established retention policy. Do not rely on hiding a button.
- Decide whether post removal should be reversible (for example, a moderated/hidden status with reason and actor) rather than permanent deletion. If permanent removal is retained, document the consequences for reports and audit evidence.
- Make moderation actions and their audit records atomic where possible, or use a trusted, retryable workflow that cannot silently lose the audit entry after the post/report action succeeds. Audit records should include actor UID, action, target type and ID, prior/new status, reason, and server timestamp, and should be immutable to ordinary clients.
- Ensure report records remain understandable if the referenced post is removed. Preserve enough non-sensitive target metadata for investigation without unnecessarily copying private content.
- Add comment reporting/moderation only with equivalent authorization, abuse prevention, audit logging, and retention rules when comment functionality is implemented.

### Required emulator tests

- A signed-in member can report an existing published post using only their own reporter UID and the correct post owner UID.
- Deny unauthenticated reports, spoofed reporter IDs, mismatched post-owner IDs, nonexistent targets, invalid status, client-supplied review fields, oversized reasons, and invalid timestamps.
- Deny duplicate/rate-limit bypasses according to the selected enforcement design.
- Ordinary members cannot list/read all reports, alter report status, or change reviewer metadata.
- Only the administrator can read moderation queues, resolve/dismiss reports, and remove or hide posts.
- A member cannot remove another member's post or bypass moderation by calling Firestore directly.
- Verify the audit entry is created exactly once for each successful moderation action, including retry and partial-failure cases.
- Verify report history remains useful after a post is hidden or removed and that unrelated posts/comments/messages are preserved.

**Release blocker:** the client implements post reports and a basic admin queue, but the exact deployed Firestore rules, duplicate/rate-limit enforcement, audit atomicity, and any comment-moderation feature have not been verified. Do not assume the admin UID check secures the database, and do not deploy moderation changes until the rules and emulator tests prove these restrictions.

## Finding 10 — community publishing and feed safety need server-side validation and privacy controls

The review-branch `community.html` feed queries up to 50 documents where `status == "published"`, ordered by `createdAt`. It uses DOM `textContent` for author names, post titles, and post text, which avoids interpreting those fields as HTML. It only renders image URLs when they are HTTPS URLs on `res.cloudinary.com`. These are positive client-side safeguards.

However, the publishing form writes every new post directly with `status: "published"`; there is no moderation/pending state or automated content review in this flow. Text length is limited to 2,000 characters in the client, and the selected photo is checked for JPEG/PNG/WebP MIME type and a 5 MB size limit in the browser. Those checks can be bypassed by direct API requests and do not prove that the uploaded bytes are a genuine safe image. The upload uses the Cloudinary unsigned upload preset `gbd_business_photos`; the preset's server-side restrictions and abuse protections were not available for verification in this repository.

The post document copies `authorName` and `authorPhoto` from client-side profile/auth data. If no display name exists, the fallback uses the email address's local-part as the public author name. The feed currently renders the author name but does not render `authorPhoto`. This can expose an identifier a member did not intend to publish. The post's author name/photo are client-supplied and must not be treated as verified identity fields.

The feed loads only the newest 50 posts and has no pagination or incremental loading. This is a scalability and discovery limitation, not by itself a security vulnerability. The current page also includes its own sign-in gate; its message that signed-out visitors can view public posts does not override the shared `auth-guard.js`, which redirects non-public pages to sign-in. Confirm the intended access policy before advertising the community feed as publicly readable.

### Required safeguards before release

- Enforce post creation in Firestore rules or a trusted backend: authenticated active author, `userId == request.auth.uid`, strict allowed fields, bounded strings, allowed image URL host/path, server timestamps, and an allowed initial moderation status. Ignore or reject client-supplied author identity fields that could impersonate another member.
- Decide whether member posts should publish immediately or enter `pending` until automated or administrator review. If immediate publication is retained, define report-triggered hiding/escalation and enforce status transitions server-side.
- Validate uploaded image content and size at the upload service, not only by browser MIME/size checks. Restrict the Cloudinary unsigned preset to the intended folder, image resource type, formats, file size, transformations, and upload limits; use a trusted signed upload flow if preset restrictions cannot prevent abuse. Verify the returned asset belongs to the expected account/folder before saving its URL.
- Do not use an email local-part as a public display name. Use an explicitly public display name or a neutral fallback. Treat author name/photo snapshots as display metadata only; ensure they cannot be used to forge a verified badge or impersonate another UID.
- Keep rendering user content through safe text nodes; do not replace this with `innerHTML` for member-supplied text. Continue validating image URLs before assigning them to image elements.
- Add server-side limits for post frequency, text length, image count/size, and repeated uploads. Define cleanup for orphaned Cloudinary uploads if the Firestore write fails after upload.
- Add cursor-based pagination using `createdAt` and document snapshots rather than loading only the newest 50 indefinitely. Preserve the published-status filter in the query and corresponding Firestore rules.
- Decide whether signed-out users should see community posts. Align the page's copy, shared auth guard, Firestore read rules, and privacy expectations; do not describe the feed as public if sign-in is required.
- Keep member deletion limited to the author's own post, and prefer a reversible moderation state for administrator removal where report/audit history must remain intact.

### Required emulator and integration tests

- Deny unauthenticated or disabled-account post creation; spoofed `userId`; unknown fields; invalid status; oversized text; invalid image URL; client-selected author verification; and client-supplied moderation/review fields.
- Verify ordinary members can read only the intended published posts and cannot read pending/rejected or private content; verify admins can review all moderation states.
- Verify author self-deletion is limited to their own post and administrators can moderate other posts only through authorized transitions.
- Test real image uploads with spoofed MIME types, oversized files, unsupported formats, malformed URLs, wrong Cloudinary folders, and upload-success/Firestore-failure cleanup.
- Confirm author display names never fall back to email identifiers and cannot claim another member's verified identity.
- Verify pagination has stable ordering, no duplicates or omissions between pages, and rules permit the constrained query.
- Verify the selected signed-out access policy consistently across auth guard, feed UI, and Firestore rules.

**Release blocker:** the client has useful safe text rendering and basic Cloudinary URL checks, but post publication is immediate, upload/content restrictions are only partially client-side, public author metadata is client-supplied, and the intended signed-out feed policy is inconsistent with the shared auth guard. The Cloudinary preset configuration and exact deployed Firestore rules have not been verified. Do not deploy changes based only on this review.

## Finding 11 — public member profiles need backend privacy enforcement and published-post filtering

The review-branch `public-member.html` loads `publicProfiles/{uid}` directly and hides the profile only after the document is returned when `discoverable !== true`. The member-discovery page also queries public profiles with `discoverable == true`, and the profile editor/settings pages synchronize that field with the member's private `users/{uid}.preferences.profileVisible`. These client-side checks improve the experience, but a direct document read can bypass the page check unless the deployed Firestore rules independently deny reads of non-discoverable profiles. The exact production rules are not in this repository and have not been verified.

A second issue is that the public profile page queries `posts` using only `authorId == targetId`, then displays the newest ten returned documents. It does not constrain the query to `status == "published"`. If the collection contains drafts, pending, rejected, hidden, or otherwise private posts, the page could display them if the Firestore rules permit the query/read. The likes-received total is also calculated from that same unfiltered set. The profile page uses safe text nodes and restricts displayed photos to HTTPS Cloudinary URLs, but those rendering safeguards do not establish that the underlying post data is public.

The public profile currently displays display name, username, city/country, bio, profile photo, cover photo, follower/following counts, recent post content, post photos, and an online indicator. It does not intentionally render the private `users/{uid}` email field. Online presence publication checks the member's `presenceSettings/{uid}.showOnlineStatus` preference before writing a live connection; the public profile consumes the resulting presence set. However, the Realtime Database rules and read access for presence settings must be verified independently. The settings UI initially checks the online-status control as enabled until the asynchronous preference listener supplies the saved value, so the UI may briefly show a stale default while loading.

### Required safeguards before release

- Enforce `publicProfiles/{uid}` read access in Firestore rules: the owner may read their own profile; other members may read only when `discoverable == true`; unauthenticated access must follow an explicit, documented policy. Do not rely on the page's post-read visibility check.
- Validate writes to public profile documents: bind `userId` to `request.auth.uid`, allow only approved public fields, reject email, phone, private preferences, account-control fields, and arbitrary verification claims, and validate field types/lengths. Verification badges must be controlled by trusted admin/backend state, not member-editable fields.
- Filter public profile post queries to `status == "published"` and enforce the same constraint in Firestore rules. Pending, draft, rejected, hidden, and deleted posts must never be readable through a public profile. Calculate public engagement totals only from eligible published posts.
- Define whether signed-in members only or the public can view profile metadata, posts, and connections; align auth guard, UI copy, query shape, and rules.
- Ensure the online indicator is shown only when the target member has enabled `showOnlineStatus`. Confirm that presence reads and presenceSettings reads/writes are scoped appropriately and that a member cannot read or modify another member's private preference.
- Avoid exposing private contact details or private profile preferences in `publicProfiles`; review legacy documents for fields that should not be public and migrate/remove them safely.
- Load saved privacy preferences before presenting the settings controls as ready; do not briefly imply that online visibility is enabled when the saved preference is still unknown.
- Add Firestore and Realtime Database emulator tests for owner reads, discoverable/non-discoverable direct reads, public list queries, profile-field allowlists, verification spoofing, private-post reads, published-post queries, presence visibility off/on, and cross-user presence-settings access.

**Release blocker:** the browser hides non-discoverable profiles only after reading their documents, and public profile posts are queried without a published-status filter. The exact deployed Firestore and Realtime Database rules are unavailable in this repository and have not been verified. Do not publish this branch or treat profile privacy as secure until direct-read denial and published-only post access pass emulator tests against the intended rules.

## Finding 12 — authentication guards are present, but session expiry and disabled-account enforcement still require backend proof

The review inspected `auth-guard.js`, `account.html`, `home.html`, `messages.html`, and `settings.html`.

Positive controls observed:
- `auth-guard.js` listens to Firebase ID-token changes, redirects signed-out visitors from protected pages to the account page, and checks `accountControls/{uid}` before removing the protected-page loading lock.
- Account statuses `disabled`, `suspended`, and `removed` cause the client to stop presence/call alerts, sign out, and redirect to login.
- If the account-control read fails, the guard fails closed by stopping presence/call alerts, signing out, and redirecting.
- The email/password login path checks `emailVerified`; registration sends verification and signs the new user out until they verify.
- The shared sign-out helper awaits Firebase `signOut`, clears session storage, and navigates to the login page. The inspected home and settings sign-out actions use that helper.
- The guard masks protected pages during navigation and reloads a page restored from the back-forward cache.
- A background lock marker is recorded when the protected page is hidden; returning after the configured one-minute background threshold signs the member out. A separate inactivity timer is configured for 15 minutes.

Remaining risks and verification gaps:
- These are browser-side guards. A user can bypass client navigation and call Firestore, Realtime Database, Storage, or callable/backend endpoints directly unless every protected resource independently enforces authentication and active-account status.
- The guard treats a missing `accountControls/{uid}` document as an active account. Confirm that the intended policy is fail-open for legacy accounts and that only trusted admin/backend code can create or change account-control records. Rules must prevent members from changing their own status.
- A successful client-side sign-out does not prove that previously issued ID tokens, refresh tokens, other devices, push subscriptions, or already-open listeners have been revoked. The repository code inspected here does not establish server-side refresh-token revocation or a global session/device revocation workflow.
- The account guard's ID-token listener checks account status when the page loads and when Firebase emits a token change. The 15-minute inactivity timer signs out locally, but this is not a server-side session lifetime policy. Confirm token refresh and disabled-account enforcement on long-lived sessions and multiple devices.
- The background lock is a client-side convenience, not an authorization boundary. It depends on browser lifecycle events and session storage, which can be unavailable or behave differently across browsers.
- The email verification check is explicit in the email/password path. Verify the intended verification policy for Google and phone authentication, including linked providers and legacy accounts.
- A protected page that omits `auth-guard.js` could render before its own page-level auth check. The sample inspected pages include the shared guard, but a complete site-wide inventory was not completed in this pass.
- No emulator, two-device, refresh-token revocation, offline, or browser back/forward runtime tests were run. The repository does not include the deployed Firestore rules, so their active-account coverage cannot be confirmed.

### Required safeguards before release

- Enforce active-account checks in Firestore rules for every protected collection and subcollection, Realtime Database rules, Storage access policy, and trusted backend endpoints. Deny access for disabled/suspended/removed users regardless of page or API path.
- Restrict all reads/writes of `accountControls` to trusted administrator/backend paths; members must not create, edit, or delete their own control records. Validate allowed statuses and protect the primary administrator.
- Decide and document whether a missing account-control record means active or denied; test legacy accounts and account provisioning accordingly.
- Implement and test server-side refresh-token revocation or equivalent session invalidation for disable/remove actions, including other devices. Clear or invalidate push registrations and terminate active listeners/calls as part of the trusted workflow.
- Apply one explicit verification policy to email, Google, phone, and linked sign-in providers.
- Inventory every protected HTML route and ensure the shared guard runs before protected content is displayed; keep page-level checks as defense in depth.
- Test sign-out, direct URL entry, browser back/forward cache, tab restore, offline/online transitions, background return after one minute, inactivity after 15 minutes, token refresh, disabled-account changes while a page is open, and concurrent sessions.
- Use emulator/integration tests to prove that disabled accounts cannot read or write protected data even when bypassing the website.

**Release blocker:** client-side authentication and account-control checks are present, but deployed database/storage rules, trusted account-control administration, refresh-token revocation, multi-device session invalidation, and complete protected-route coverage have not been verified. Do not treat the site as secure against disabled-account access until these checks pass against the intended production-equivalent rules and backend.

## Finding 13 — push notification delivery and device subscription lifecycle are not fully verified

### What the review-branch client currently does

- The Messages page registers the root-scoped `/service-worker.js` and requests browser notification permission when the member taps the notification control.
- It obtains the VAPID public key from the external Cloudflare Worker, creates or reuses a browser Push API subscription, then posts the Firebase ID token and subscription JSON to the Worker's `/subscribe` endpoint.
- When browser permission is already granted, the Messages page attempts to register the subscription again after authentication.
- Outgoing calls invoke the Worker's `/notify` endpoint with the target UID, call ID/type, caller display name, and an HTTPS-only caller photo.
- Outgoing text, media, and forwarded messages invoke `/notify-message` with the sender's Firebase ID token, conversation ID, and message ID.
- The service worker handles background `push` events, displays a notification, restricts notification-click navigation to the same origin, and opens or focuses a GBD page.
- When Messages is open, the client also detects unread-count increases and can show a local notification while the page is hidden. This foreground listener cannot run after the page has been closed; closed-app delivery therefore depends on successful Worker delivery to a valid push subscription.

### Gaps and risks found in the repository

- The inspected Messages sign-out path redirects to the account page but does not visibly unsubscribe the browser Push API subscription or call a Worker endpoint to detach the current UID/device association.
- No `pushsubscriptionchange` handler was found in the service worker. Browser subscription rotation/expiration may therefore leave the server with a stale endpoint unless the user opens Messages and successfully registers again.
- A browser subscription is device/browser scoped, while the Worker associates it with an authenticated UID. The repository does not show a verified account-switch protocol that removes the previous UID association before registering the same browser subscription for a different account. On shared phones, this creates a risk of stale or misdirected notifications.
- No server-side source for the Cloudflare Worker was found in this repository. Its Firebase token verification, UID ownership checks, subscription storage, endpoint rotation, deduplication, retry policy, TTL, rate limits, and account-switch cleanup cannot be audited from this code.
- The call push is requested as soon as the caller creates the call document. The repository does not establish that the Worker checks the current call state before delivering, or that a push can be cancelled/expired when the caller cancels or the callee answers before delivery. A delayed notification may therefore describe a call that is no longer ringing.
- The service worker trusts the payload's title/body text after length limits. The Worker must ensure message payloads contain no private message text, email address, phone number, or other sensitive content unless that disclosure is explicitly intended. The current client passes caller display name and photo for calls; its fallback caller name can be derived from the Firebase user's email.
- The service worker's same-origin URL validation is a useful safeguard, but the Worker must also construct safe payload URLs and must not accept arbitrary caller-supplied notification content or navigation targets.
- The client logs push errors and, for calls, tells the caller that push delivery may have failed. This is useful feedback but does not establish delivery, display, or acknowledgement on the recipient's phone.
- The client-side unread notification path depends on a live Firestore listener and cannot serve as a fallback when the app is closed, the device is offline, or the browser has suspended the page.
- No Android browser/PWA runtime test, closed-app delivery test, offline/reconnect test, shared-device account-switch test, token-expiration test, duplicate-delivery test, or real two-device call/message test was run. Worker health checks and invocation counts do not prove end-to-end delivery to a recipient.

### Required safeguards before release

- Audit and version-control the Cloudflare Worker source (or provide a reproducible reviewed artifact). Verify every endpoint authenticates Firebase ID tokens, derives the sender UID from the verified token, checks conversation/call membership, validates target UID and payload schema, and prevents arbitrary users from registering or sending notifications for another UID.
- Bind each stored subscription to a verified UID and device/subscription endpoint. On sign-out or account switch, securely detach the old UID association; define whether the browser subscription is retained for the next signed-in account or unsubscribed. Never let a stale subscription remain silently associated with a previous account.
- Handle subscription rotation/expiration, failed endpoints, re-subscription, and deletion. Implement a service-worker `pushsubscriptionchange` recovery path where supported and a reliable authenticated registration refresh when Messages opens.
- Ensure push payloads are minimal and privacy-safe. Prefer generic message alerts without message body text; validate caller display names and photo URLs server-side; never include email addresses or private conversation content by default.
- Before sending or delivering a call alert, verify the call still exists, is addressed to the authenticated target, and remains in a ringing state. Set bounded message TTLs, suppress stale/cancelled/answered call notifications where possible, and define how call status changes are reconciled after a delayed push.
- Make notification delivery idempotent and observable with safe event IDs, bounded retries, stale-endpoint cleanup, and delivery/error metrics that do not expose message contents or credentials.
- Test permission granted/denied/default, browser closed, PWA closed, device offline, app backgrounded, subscription expiration, token refresh, sign-out, account switch, multiple accounts on one phone, duplicate pushes, stale calls, answered calls, cancelled calls, and notification-click navigation on supported Android browsers and at least two real devices.
- Keep foreground local notifications as a convenience only; prove closed-app delivery independently through the Worker and browser push infrastructure.

**Release blocker:** the repository contains the client registration, push triggers, and service-worker display handlers, but the external Worker implementation and end-to-end recipient delivery have not been verified. Do not claim reliable closed-app message/call notifications or safe shared-device subscription handling until the Worker audit and real-device tests pass.

### Additional call-ordering and foreground privacy findings

- The outgoing-call flow creates the Firestore call document, then starts `sendIncomingCallPush()` immediately. It only afterwards acquires local media, creates the peer connection, creates/sets the SDP offer, and writes the offer to Firestore. A push can therefore reach the callee before the offer is available or before caller media/connection setup succeeds. If setup later fails, the client attempts to mark the call ended, but there is no verified Worker cancellation/retraction mechanism for a push already queued or delivered.
- The foreground unread-message notification uses `conversation.lastMessage` as its notification body when the page is hidden. That can reveal private message text on a lock screen or shared display. This is separate from the Worker-based push path and should also be privacy-safe.
- The service worker uses `requireInteraction` for incoming-call notifications and uses a call-specific tag, but it does not itself query Firestore to confirm that the call is still ringing when the notification is displayed or tapped. Any stale-call suppression must therefore be implemented by the trusted Worker and/or the opened Messages page.
- The service worker's notification click handler opens/focuses the Messages page, but it does not itself validate that the signed-in user is still the call recipient or that the call remains active. The Messages page and backend rules must enforce that before exposing call details or allowing acceptance.
- The shared auth guard stops its in-page incoming-call Firestore listener on sign-out and account-control failure, but this is not equivalent to removing a browser push subscription or clearing the Worker's UID-to-subscription association.

### Required call and lock-screen privacy safeguards

- Reorder outgoing call setup so the call offer and required call state are durably written before asking the Worker to notify the callee. If setup fails or the caller cancels, mark the call ended and ensure the Worker suppresses any queued notification for that call ID.
- Require the Worker to verify call membership and current `ringing` state immediately before delivery; use short TTLs and idempotent call event IDs. On notification click, re-check authenticated recipient and current call state before showing an accept action.
- Make lock-screen message notifications generic by default (for example, “You have a new message”) rather than displaying `lastMessage` or private message content. If preview text is ever offered, it must be an explicit privacy preference with a safe default and consistent behavior across foreground and background delivery.
- Add integration tests that deliberately delay media acquisition/SDP creation, cancel the call before push delivery, answer before a delayed push arrives, sign out before tapping an old notification, and inspect notification content while the device is locked.

## Finding 14 — voice-to-video upgrade does not implement recipient consent

### Observed call-control behavior

- The caller's Video control immediately opens the caller camera, adds a video sender to the active peer connection, creates a WebRTC offer, writes an `upgrade-offer` signal, and changes the caller's local call type to video before the recipient has accepted anything.
- The callee's `watchCallSignals()` handler processes an incoming `upgrade-offer` automatically. It changes the remote description, requests camera permission, adds its own camera track, creates an answer, and sends `upgrade-answer`. No accept/decline confirmation UI or explicit recipient action is present in this signal path.
- The shared call document's `callType` is updated to video by the caller before the recipient responds, so the stored state can claim video while the callee has not consented or completed camera setup.
- If the callee denies camera permission or setup fails, the signal handler only logs the error. The caller may remain with video tracks and a pending upgrade offer; there is no clear decline response or coordinated rollback to voice.
- The caller's upgrade flow adds the camera track before negotiation. On failure it reports an error and changes the displayed state to voice, but the inspected catch path does not remove/stop the newly added camera track or restore the peer connection's video sender.
- The existing session-token checks protect against many late asynchronous operations after hangup, but they do not supply the missing consent protocol or full upgrade rollback.

### Required behavior before release

- A caller's request must create a pending upgrade request with a unique request ID and target UID, without changing the active call type or exposing camera video to the recipient.
- The recipient must receive a clear in-call prompt with explicit Accept and Decline actions. No camera permission request or camera capture should occur on the recipient device until Accept is tapped.
- Only after acceptance should both clients negotiate the video tracks and update the shared call type to video. The request must be bound to the current call ID, participants, and session/version so stale requests cannot affect a later call.
- Decline, timeout, camera-permission denial, SDP failure, network failure, or either participant ending the call must clear the pending request and leave both participants in the original voice call.
- On any failed upgrade, stop and remove newly acquired camera tracks, remove or disable the video sender as appropriate, restore the prior call UI/state, and synchronize a clear failure/decline status on both devices.
- Provide visible pending, accepted, declined, timed-out, and failed states; disable duplicate upgrade requests while one is pending.
- Add two-device integration tests for accept, decline, no response/timeout, camera permission denied, caller cancellation during request, callee hangup, delayed/stale upgrade signals, and recovery to a working voice call.

**Release blocker:** the current code performs an automatic offer/answer upgrade and does not ask the recipient to accept or decline. It does not meet the required consent-first voice-to-video behavior. Do not describe voice-to-video upgrade as fully functional until the protocol, rollback, rules, and two-device tests are implemented.

## Finding 15 — call controls have incomplete device routing and participant-visible state

### Observed behavior

- The microphone control toggles the local audio track's `enabled` property and updates only the local button's title, CSS state, and `aria-pressed`. No mute/unmute signalling message or shared call-document field is written for the other participant to see.
- The camera control similarly toggles the local video track and updates only the local button. No explicit camera-on/camera-off state is sent to the other participant, so the remote interface cannot reliably show the other member's control state.
- The speaker control first attempts to play remote audio, then requires both `HTMLMediaElement.setSinkId()` and `navigator.mediaDevices.selectAudioOutput()` to choose a device. If either API is unavailable, the UI advises using the phone's own audio menu. This is an honest fallback, but the app cannot guarantee or programmatically switch speakerphone output on every Android browser/device.
- The call overlay contains no in-call recording button or call-recording workflow. The `MediaRecorder` occurrence in this file belongs to the separate voice-message composer recorder, not recording a live call.
- The camera and mute controls do operate on the current local live media track when one exists; they show local pressed/title state. The camera control is only shown for video calls. This local behavior is not proof of synchronized state or successful device routing.
- Ending or declining writes a status update to the call document and then clears local media/UI. If the Firestore update fails, the UI still clears locally and shows an error (or a local-end notice); the remote participant's cleanup then depends on its listener, connectivity, and server rules. No two-device test was performed.

### Required behavior before release

- Add authenticated, participant-only call-state signalling for microphone muted/unmuted and camera enabled/disabled. Validate sender UID, call membership, call ID, and event ordering in Firestore rules or a trusted backend.
- Show clear remote participant mute/camera indicators and keep them synchronized across reconnects and late-arriving events. Do not infer remote state solely from missing video frames or audio.
- Keep the speaker control capability-aware: report whether output selection is supported, provide a clear system-audio fallback, and never show an active speaker state unless the browser confirms the selected output. Test the actual Android devices/browsers supported by GBD.
- Decide whether live-call recording is a product feature. If offered, implement explicit consent from both participants, visible recording state, secure storage/access controls, retention/deletion policy, and applicable legal/privacy notices. Do not label voice-message recording as call recording.
- Make end-call state transitions robust and idempotent. Both participants must release media and listeners after an authoritative ended/rejected state, including reconnect and offline recovery; surface when only local cleanup succeeded.
- Add two-device tests for mute/unmute, camera on/off, speaker support and fallback, switching audio devices, remote hangup, network loss during hangup, and cleanup after app backgrounding.

**Release blocker:** local mute/camera toggles exist, but remote participant-visible synchronization is absent; speaker routing is browser/device dependent; and in-call recording is not implemented. Do not describe these capabilities as universally working or synchronized until the required protocol and device tests pass.

## Finding 16 — incoming-call expiry and missed-call recovery gaps

### Observed behavior

- The Messages page listens to call documents for the signed-in user's participant membership. It displays an incoming-call overlay when it observes a callee-side call whose status is `ringing`.
- No unanswered-call deadline or expiry transition is implemented in the inspected client flow. The call can remain in `ringing` indefinitely if neither participant changes it and no trusted backend process expires it.
- The missed-call conversation entry is created only when the Messages-page listener observes a call change with status `ended` and no `acceptedAt`. It writes one event per caller/callee role and updates the conversation's last-message fields.
- The callee's missed-call alert is also generated by that page listener. If the app is closed while the call ends, that listener is not running, so this client-side path cannot guarantee a missed-call event or alert.
- A call changed to `rejected` is removed from the pending incoming-call set but is not recorded by this missed-call path. This may be intentional for a declined call, but the product must define and implement separate declined-versus-unanswered history consistently.
- The caller starts the push request after creating the ringing call document but before media acquisition, peer-connection setup, and writing the offer. A setup failure can then mark the call `ended`; the current missed-call listener can interpret that as an unanswered call even though the recipient may never have had a usable offer.
- The service worker displays incoming-call push notifications and opens/focuses the supplied same-origin URL on tap. It does not query Firestore to confirm that the call is still ringing, expired, rejected, or already accepted before showing or opening the notification. The notification click path does not itself accept the call.
- The shared auth-guard alert can decline a ringing call from another signed-in page by updating its status to `rejected`; the Messages-page missed-call writer does not treat that status as a missed call.
- No backend expiry job, scheduled function, trusted missed-call writer, or runtime test for closed-app/offline delivery was verified in this repository review.

### Required behavior before release

- Implement a trusted, server-side call lifecycle deadline. Expire unanswered ringing calls idempotently after a documented duration, using server timestamps and a transaction or equivalent conditional update so an accepted/ended/rejected call cannot be overwritten by a late expiry.
- Distinguish `ringing`, `accepted`, `rejected`, `missed`, `ended`, and setup-failure outcomes. Do not classify caller-side media/offer setup failures as missed calls for the callee.
- Create missed-call conversation events through a trusted, retryable backend process or another design that works when both clients are closed. Enforce participant identity, conversation membership, one event per call and audience, and safe server-generated fields.
- Define whether a deliberate decline appears as a declined-call event, and implement that behavior consistently for both participants. Do not silently conflate declined and unanswered calls.
- Before displaying or routing an incoming-call notification, validate the call's current state and intended recipient through the trusted notification service. On tap, open the correct conversation and re-check the call state; never auto-answer solely because a notification was tapped.
- Make push delivery and missed-call notifications resilient to offline devices, duplicate delivery, expiry, and stale notifications. Use generic lock-screen content unless the member has explicitly chosen to expose caller details.
- Add emulator/backend and two-device tests for unanswered timeout, answer racing expiry, decline, caller setup failure, caller cancellation, app closed/backgrounded, offline/reconnect, duplicate events, stale push taps, and idempotent recovery.

**Release blocker:** no authoritative unanswered-call expiry or closed-app missed-call recovery was verified. The current missed-call history depends on a live Messages-page listener and can misclassify setup failures. Do not claim missed calls are reliably recorded or notified when the app is closed until the trusted lifecycle and delivery tests pass.

