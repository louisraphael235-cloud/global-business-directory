# GBD Messaging Action and Receipt Security Follow-up

Branch: `gbd-global-social-rebuild-dec13`

Status: read-only source findings and implementation requirements. This is not a code change, ruleset, or security approval.

## 1. Additional source paths inspected

Inspected the message-rendering and action-handling section of `communication.js`, including automatic delivery/read receipts, saved-message toggles, forwarding, editing, global deletion, and message-history rendering. These findings are limited to the inspected source and must be reconciled with all other message writers before rules are implemented.

## 2. Delivery and read receipts

When a received message is rendered, the client automatically:
1. Adds the current UID to the message's `deliveredTo` array.
2. If the page is visible, adds the current UID to `readBy` and sets the current user's conversation unread count to zero.

Risks and requirements:
- Firestore rules must ensure a participant can add only their own UID to the appropriate receipt field.
- A participant must not be able to add another UID, remove an existing receipt, alter sender/content, or mark a message in an unrelated conversation as read.
- The message must belong to the conversation and the caller must be the intended recipient, not its sender.
- The parent unread-count update must be restricted to the authenticated user's own map key. Do not permit arbitrary updates to the entire `unreadCounts` map.
- The current implementation marks the whole conversation read when any received message is rendered. This is a coarse receipt model; consider a last-read timestamp or per-user last-read message pointer to avoid races and repeated writes.
- Client-side receipts are not authoritative proof that a person actually viewed or heard content.

## 3. Saved messages

The client toggles the current UID in a shared message-level `savedBy` array using `arrayUnion` / `arrayRemove`.

Risks and requirements:
- Rules must constrain changes to the authenticated participant's own UID only.
- A user must not remove another participant's saved state or rewrite the array.
- Consider a per-user saved-message subcollection or user-owned saved-message index rather than a shared mutable array. This is easier to secure and avoids exposing one participant's saved list to the other.
- Saved-message queries and deletion behavior need explicit design, especially when a message is deleted for everyone.

## 4. Edit and delete for everyone

- The sender can edit text messages by updating `text`, `edited`, and `editedAt`; the parent conversation preview is separately updated.
- The sender can globally delete a message by clearing `text`, `mediaUrl`, and `mediaType`, then setting `deletedForEveryone`, `deletedBy`, and `deletedAt`.
- The client checks sender ownership before showing controls, but that is only UI behavior.

Rules must:
- Require the authenticated UID to equal the immutable original `senderId`.
- Restrict edits to eligible text-only messages and an explicit maximum text length.
- Keep `senderId`, `senderName`, `createdAt`, media identity, and message identity immutable.
- Permit a one-way deletion transition only; a deleted message cannot be restored or repopulated.
- Bind `deletedBy` to the authenticated sender and validate deletion timestamps.
- Prevent a sender from changing another message or a call-event record.
- Ensure parent preview updates cannot be used to forge unrelated conversation metadata. A trusted backend or tightly constrained transaction/rules design may be preferable.

## 5. Forwarding

- The client creates a new message in a target conversation, setting the current sender, forwarding metadata, optional Cloudinary media URL/type, and a new creation timestamp.
- It increments the target recipient's unread count and updates the target conversation preview in the same batch.
- The client filters target conversations to exclude the active conversation, but rules must enforce target participation.
- Rules must validate the new message as a fresh message authored by the current user, restrict the copied fields to allowed content, validate media host/type, and prevent spoofed sender identity or arbitrary extra fields.
- Forwarding should not carry privileged metadata such as original read receipts, saved state, deletion state, or call-event fields.
- Decide whether forwarding media references the original asset or creates a new copy, and define what happens if the source message is later deleted.

## 6. Conversation metadata and typing

- Typing updates the parent conversation's `typingUsers` array using the current UID.
- Typing state should be self-scoped, participant-only, bounded, and automatically expire or be cleaned up after disconnect/staleness.
- The client writes wallpaper fields on the shared conversation document. Product behavior must decide whether wallpaper is shared by both participants or personal to each participant. If personal, move it under per-user preferences.
- Inbox controls use fields including `archivedBy`, `pinnedBy`, and `mutedBy`. These should be self-scoped: a user may add/remove only their own UID and must not change the other participant's preference.
- Unread counts, archive/pin/mute preferences, typing state, and wallpaper should not share one broad conversation-update permission.

## 7. Message history visibility

- The message listener filters call-event messages by `callAudienceUid` in the client after receiving the snapshot.
- Client-side filtering does not prevent the other participant from reading the event document. If call events are intended to be private to one audience, enforce that in rules or store them in a user-specific path.
- Ordinary messages should remain readable by both conversation participants, subject to the product's deletion and retention policy.

## 8. Required tests before rules implementation

Add positive and negative emulator tests for:
- Recipient adds own UID to deliveredTo/readBy.
- Sender or nonparticipant attempts to add a receipt.
- Any participant attempts to add a different user's UID or remove an existing receipt.
- Recipient updates only their own unread-count entry.
- One participant attempts to alter another participant's unread count, archive, pin, mute, typing, or saved state.
- Sender edits own eligible text message; non-sender and nonparticipant edits are denied.
- Deleted message cannot be restored, edited, forwarded, or have media reattached.
- Sender deletes own message once; another participant cannot globally delete it.
- Forwarding into a conversation where the sender is not a participant is denied.
- Forwarded messages cannot forge sender, receipt, deletion, saved, or call-event metadata.
- Call-event visibility is enforced by rules, not only client filtering.
- Concurrent receipt updates and conversation preview writes do not overwrite each other's map fields or preferences.

## 9. Status and next dependency

This follow-up does not complete the repository-wide write-field inventory. Remaining action handlers, inbox controls, saved-message queries, and all other message creation paths must be checked before writing rules. Cloudinary unsigned upload preset configuration also remains unverified.

No application code, Firestore rules, indexes, Cloudinary settings, Worker settings, Firebase data, emulator, or production deployment was changed or run.
