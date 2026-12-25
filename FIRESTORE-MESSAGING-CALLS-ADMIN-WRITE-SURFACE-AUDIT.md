# Firestore Messaging, Calls and Admin Write-Surface Audit

**Source branch:** `rebuild/gbd-clean-start`  
**Review branch:** `review/education-autocomplete-only`  
**Scope:** Static source inspection. No production rules or application code changed.

## Messaging and conversation writes

| Path | Confirmed operation | Security requirement |
|---|---|---|
| `conversations/{conversationId}` | Member-to-member conversation created transactionally with type, customer/owner IDs and names, exactly two participants, last-message preview and timestamps. | Only the two intended participants; verify IDs against trusted member/business records; prevent participant or conversation-type changes by members. |
| `conversations/{businessId}_{customerUid}` | Business conversation created transactionally after checking approved business and owner account. | Customer must be authenticated, business approved, customer cannot be owner, owner and customer must match trusted business data. |
| `conversations/{conversationId}/messages/{messageId}` | Message created with caller-supplied message fields plus authenticated sender UID/name and timestamp; server read-back follows. | Sender must be a participant and equal auth.uid; strict allowed fields, content/media validation, no spoofed call-event or deletion metadata. |
| `conversations/{conversationId}` | Separate update of lastMessage, lastMessageAt and recipient unread count after message creation. | Only participant-specific preview/unread fields; caller cannot alter another participant's unread count or conversation identity. |
| `conversations/{conversationId}` | Updates typingUsers via arrayUnion/arrayRemove. | Only the caller's own UID may be added/removed. |
| `conversations/{conversationId}` | Updates chatWallpaper and wallpaperUpdatedAt. | Only participant's own preference; current schema appears shared at conversation level, so consider per-user preference map to prevent one participant changing the other's wallpaper. |
| `conversations/{conversationId}` | Updates caller's unreadCounts entry, archivedBy, mutedBy and pinnedBy membership. | Enforce own-UID-only changes and preserve all other participants' values. |
| `conversations/{conversationId}/messages/{messageId}` | Soft-delete updates text/media fields, deletedForEveryone, deletedBy and deletedAt; bulk action uses batches. | Only participant may delete; decide whether deletion-for-everyone is permitted for sender only or either participant; bind deletedBy to auth.uid and preserve sender/createdAt. |
| `conversations/{conversationId}/messages/{messageId}` | Saved-message lookup uses savedBy array membership; the save mutation itself was not located in the inspected snippets. | Find exact save/unsave handler before finalizing rules; constrain any savedBy mutation to caller's own membership. |
| `users/{uid}` | Block/unblock updates blockedUsers with arrayUnion/arrayRemove. | Only owner can update own blockedUsers and only own UID's selected peer entry; validate UID values. |
| `reports/{autoId}` | Messaging contact report creates type, reportedUserId, reporterId, conversationId, reason, status "new", createdAt. | reporterId must equal auth.uid; validate reporter is a conversation participant; prevent client status escalation. |

## Calls and signaling

| Path | Confirmed operation | Security requirement |
|---|---|---|
| `calls/{autoId}` | Outgoing call creates conversationId, callerId, calleeId, caller/callee names, participants array, callType, status "ringing", createdAt. | Caller must equal auth.uid; callee must be the other conversation participant; participants must exactly match the conversation; status/type allowlists. |
| `calls/{callId}` | Call status updates include ended status and timestamps; video upgrade updates callType. | Only caller/callee can perform valid state transitions; prevent arbitrary participant, identity, or status changes. |
| `calls/{callId}/signaling/{autoId}` | Signaling records include senderId, recipientId, kind, payload/extra data and createdAt. | Sender must equal auth.uid and be a call participant; recipient must be the other participant; restrict kind and payload size/shape. |
| `conversations/{conversationId}/messages/call-{callId}-{role}` | Transaction creates a call-history event with senderId, callAudienceUid, direction, peer name, call type/status/id, optional duration, and timestamp; may update conversation preview/unread count if event is current. | Only the call participant whose audience UID equals auth.uid may create their own event; validate call document and conversation membership; clients must not fabricate completed calls or duration. |

The call UI also attempts to close a late-created call after timeout/cancellation. That cleanup write must be authorized as a valid state transition and must not allow arbitrary call status edits.

## Admin write surfaces

| Path | Admin action | Security requirement |
|---|---|---|
| `communityPosts/{postId}` | Delete a community post. | Admin-only delete; member must not delete another user's post through admin route. |
| `communityReports/{reportId}` | Update status, reviewedAt, reviewedBy. | Admin-only; reviewedBy must match authenticated admin UID; status allowlist. |
| `businesses/{businessId}` | Update verified, verificationStatus, verificationReviewedAt, updatedAt. | Admin-only; verified and verificationStatus must remain consistent. |
| `reviews/{reviewId}` | Update review status. | Admin-only moderation status transitions; reviewers cannot approve their own review. |
| `supportReports/{reportId}` | Append replyHistory with recipient, subject, message, sender and sentAt. | Admin-only; constrain history shape and sender identity. |
| `accountControls/{uid}` | Merge disabled status, reason, disabledAt, disabledBy, updatedAt. | Admin-only; disabledBy must match auth.uid; never allow member self-escalation. |
| `supportReports/{reportId}` | Update status, adminNote and updatedAt. | Admin-only; validate allowed statuses and note length. |
| `businesses/{businessId}` | Update listing status and updatedAt. | Admin-only; allowlisted status transitions; owner cannot approve or reject own listing. |
| `directoryCategories/{autoId}` | Create, update name/description, delete. | Admin-only; validate names, lengths and uniqueness policy. |
| `siteAnnouncements/{autoId}` | Create title/message/status/createdAt/updatedAt/createdBy; update status; delete. | Admin-only; allowlist draft/published states; createdBy should match authenticated admin identity. |
| `adminActivity/{autoId}` | Best-effort audit event with action, details, adminEmail, adminUid and createdAt. | Admin-only; adminUid must equal auth.uid. Consider whether audit logging must be guaranteed rather than best-effort. |

## Newly identified design risks

1. **Shared conversation document contains per-user state.** unreadCounts, archivedBy, mutedBy and pinnedBy are stored on a shared document. Rules must compare before/after values so a participant can only modify their own key or array membership.
2. **Message and inbox preview are separate writes.** The message is committed and verified first; the conversation preview/unread update is attempted second. A message can be durable while preview/unread state remains stale. Test and handle this partial-success state.
3. **Call history is client-created.** A client writes call-event messages based on call status. Rules should cross-check the referenced call record, not trust client-supplied outcome or duration.
4. **Admin activity is best effort.** Admin operations can succeed while logging fails. If the audit trail is mandatory for compliance, use a trusted backend/transactional design.
5. **Admin actions must be independently authorized.** Hiding admin pages or checking the UI is not a security boundary.
6. **Wallpaper field may be shared.** Current update shape is conversation-level; if the intended experience is personal wallpaper, migrate to per-user settings rather than allowing either participant to overwrite a shared field.

## Remaining source gaps

- Exact save/unsave handlers for favorites and saved messages have not yet been identified.
- The call-related file path previously guessed as `gbd-calls.js` was not found at that repository path; call writes inspected here are in `messages.html`.
- This pass is not a complete inventory of every imported module or dynamic helper.
- The exact currently deployed production Firestore rules are still not present in the repository. Existing emulator fixture tests do not prove production compatibility.

## Required emulator cases

- Only the two conversation participants can read/write the conversation and nested messages.
- A member cannot create a conversation with forged participants, or change an existing conversation's participants/owner/type.
- Sender UID is always auth.uid; non-participants cannot send or read.
- Message creation may succeed while preview update is denied; verify UI accurately reports durable message success and stale preview warning.
- Caller can only modify their own unread count, archive/mute/pin membership, typing state and personal preferences.
- Cannot update the other participant's per-user fields or alter unrelated conversation fields.
- Message soft-delete is limited to authorized participants and allowed state transitions.
- Call create binds caller to auth.uid and exact participant pair; outsider cannot create/read/update calls.
- Signaling sender/recipient must be the two call participants; reject forged sender, recipient, kind and oversized payload.
- Call-history message must reference a real call and match authenticated audience/participant and server-side call outcome.
- Admin-only writes to community moderation, business verification, reviews, support reports, accountControls, categories, announcements and adminActivity.
- Ordinary members cannot write adminActivity or alter moderation fields.

**Conclusion:** Messaging, calls and admin operations now have documented source-level write contracts. This is still a static audit, not a live security test. The next step is to close the remaining favorites/saved-message gaps and then assemble a single collection-by-collection emulator matrix against the exact deployed rules in an isolated environment.
