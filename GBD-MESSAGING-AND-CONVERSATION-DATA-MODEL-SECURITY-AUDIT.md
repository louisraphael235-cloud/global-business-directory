# GBD Messaging and Conversation Data-Model Security Audit

Branch: `gbd-global-social-rebuild-dec13`

Status: read-only source audit and design findings. This is not an implementation or security approval.

## 1. Scope and evidence

Inspected the messaging implementation in `communication.js`, including conversation creation, outgoing text/media messages, message receipts, typing, wallpaper, missed-call records, and inbox queries. Findings below describe the inspected source only. They do not prove the current deployed app, Firestore rules, Cloudinary upload preset, or Worker behavior.

## 2. Conversation creation

### Member-to-member conversations
- The client loads the target public profile and current user's private profile before creating a conversation.
- The conversation ID is deterministic from the two participant UIDs after sorting them.
- The transaction reads the existing conversation and returns its data if it exists; otherwise it creates a document with conversationType, customer/owner identity fields, participants, lastMessage, createdAt, and lastMessageAt.
- The client-side self-message check is useful UX but must be enforced by Firestore rules.

### Business conversations
- The client loads an approved business, rejects messaging one's own business, and requires an owner UID.
- The conversation ID is business ID plus current customer UID.
- The transaction returns existing data without revalidating that its participants, businessId, customerId, ownerId, and business approval still match the expected identities.
- Recommended correction before implementation: validate the existing document inside the transaction; bind participants to the authenticated customer and current approved business owner; prevent customer/owner identity swapping; decide how owner changes affect existing conversations; ensure the deterministic ID cannot be abused to join another customer's thread.
- Firestore rules must independently validate the conversation's participants and relationship to the business. Client-side pre-reads are not a security boundary.

## 3. Conversation inbox access

- The inbox listener queries `conversations` with `participants array-contains me.uid`.
- The client renders returned documents and uses participant arrays to determine the other person.
- Rules must allow only a signed-in participant to query/read the conversation. A rule that allows arbitrary authenticated list access is unsafe; query constraints must be compatible with the participant check.
- A participant query must not expose private conversation metadata to nonparticipants.

## 4. Message creation and schema

The common outgoing-message helper writes a message and updates the parent conversation in one Firestore batch.

Observed message fields include:
- Common: `senderId`, `senderName`, `createdAt`.
- Text: `text`, optional `replyTo`.
- Media: `mediaType`, `mediaUrl`, optional `durationSeconds`, optional text caption.
- Forwarding: `forwarded`, `forwardedFrom`.
- Parent conversation update: `lastMessage`, `lastMessageAt`, recipient `unreadCounts.<uid>` increment.

Other observed message fields written elsewhere include `savedBy`, `deliveredTo`, `readBy`, `edited`, `editedAt`, `deletedForEveryone`, `deletedBy`, `deletedAt`, and call-event fields. The current source audit has not established a single exhaustive schema for every message-producing path.

The supplied rules baseline permits only a minimal message-create field set (senderId, text, createdAt) and denies message updates. It therefore does not match the observed app behavior. Do not deploy those rules as-is, and do not solve the mismatch by allowing arbitrary participant writes.

## 5. Message updates and receipts

Observed client operations include:
- Recipient delivery/read receipts using `deliveredTo` and `readBy` array updates.
- Marking the recipient's unread count as zero.
- Saving/removing a message through `savedBy`.
- Editing the sender's text and setting edit metadata.
- Deleting a message for everyone by clearing content and setting deletion metadata.
- Updating conversation preview text after edit.
- Typing presence through the conversation's `typingUsers` array.
- Per-conversation wallpaper updates.
- Pin, archive, mute and other inbox controls are present in the UI/source area and require a complete field-by-field write inventory before rules are authored.

Security requirements:
- Only the authenticated sender may edit or globally delete their own eligible message; enforce allowed field transitions and prevent senderId/createdAt rewrites.
- A recipient may add only their own UID to delivery/read receipt arrays; prevent arbitrary receipt fabrication and prevent removal or rewriting of another user's receipt.
- Saved-message state should be user-scoped. A shared mutable array can be abused to alter another participant's saved state unless rules validate exact array diffs; a per-user saved-message subcollection is a safer alternative.
- Unread counts must only be changed for the authenticated participant's own map key and should be derived/validated against actual messages where practical. A client-controlled count is not authoritative.
- Typing status must be participant-only, bounded, and self-scoped; stale typing state needs expiry/cleanup.
- Wallpaper and conversation preferences need explicit ownership semantics. Decide whether wallpaper is shared by both participants or personal per participant before designing the schema.
- Message updates must use strict per-operation field allowlists and immutable identity fields, not a broad participant update permission.

## 6. Replies, forwards and media

- Reply metadata is embedded in the new message as a `replyTo` object containing source message ID, sender ID/name, text, and optional media type.
- Forwarding creates a new message in a different conversation, sets the current sender, and may copy an allowed Cloudinary media URL and media type. The forwarded message also updates the target conversation preview and unread count.
- Image and audio uploads go directly from the browser to Cloudinary using an unsigned upload preset. The client restricts accepted file types and sizes, but client checks can be bypassed.
- Firestore rules cannot validate the contents of a remote Cloudinary asset. Cloudinary upload preset restrictions, allowed resource types, size/format limits, folder constraints, abuse controls, and moderation/cleanup policy must be verified separately.
- Rules should validate media URLs against the exact approved Cloudinary host/path pattern, media type, size/metadata fields where available, and ensure the sender is a participant. Do not accept arbitrary external URLs.
- Replies and forwards must not grant access to source content the destination conversation participant could not otherwise access; decide whether forwarding media is a new copy/reference and how deleted source content is represented.

## 7. Missed-call messages share the messaging collection

Missed-call events are written into the same nested `conversations/{id}/messages` collection and update conversation previews. They contain call identifiers, audience/direction/type/status fields. See the companion call-security design for the required call-to-conversation binding and backend/rules validation. Do not permit arbitrary call-event message creation through the normal text-message path.

## 8. Required rules and emulator test matrix

Before implementation, write explicit rules and positive/negative tests for:
- Conversation creation by valid member pair and approved business customer/owner pair.
- Existing conversation ID collision, forged participant arrays, self-conversations, changed business owner, unapproved/deleted business, and cross-customer access.
- Participant-only inbox queries and message reads; nonparticipant get/list denial.
- Text, image, audio, caption, reply and forward message creation with valid and invalid fields.
- Oversized text, invalid media host/path/type, oversized duration, malformed reply metadata, forged sender UID/name, and unexpected extra fields.
- Sender-only edit/delete; immutable sender, creation time, and message identity.
- Recipient-only delivery/read receipt changes; attempts to mark another UID as delivered/read.
- Own saved state, unread-count updates, typing status, wallpaper and other conversation preferences.
- Missed-call event forgery and mismatched call/conversation participants.
- Atomic batch behavior when message write or parent conversation update is denied.
- Duplicate submissions, offline retry, stale client state and concurrent updates.

## 9. Implementation gate

Do not write or deploy Firestore rules from this audit alone. First complete the repository-wide write-field inventory for every conversation/message action, settle shared-versus-personal preference semantics, review the Cloudinary upload configuration, and reconcile the app's exact schemas with the security matrix. Then implement only on the isolated test branch and test with the Emulator Suite using a demo project ID. No production Firebase project, data, rules, or deployment should be touched during that work.

## 10. Change and test status

- No application code changed.
- No Firestore rules or indexes changed.
- No Cloudinary settings or secrets changed.
- No Firebase CLI, Emulator Suite, browser runtime, or end-to-end tests run.
- No production deployment or live Firebase request performed as part of this audit.
