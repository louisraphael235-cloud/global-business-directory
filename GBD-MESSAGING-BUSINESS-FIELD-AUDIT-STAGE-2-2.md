# GBD messaging and business field-level audit — Stage 2.2

**Branch:** `gbd-isolated-firebase-dec13`  
**Status:** source inspection only. No rules, data, credentials or deployments changed.

## Business listing contract

The business owner portal queries `businesses` by `ownerId == auth.uid`.

New listing creation writes:
- `ownerId`, `ownerEmail`
- `businessName`, `category`, `country`, `city`, `address`
- `description`, `offerings` (up to 30 strings), `phone`, `website`
- `status: "pending"`
- `createdAt`, `updatedAt`
- `photos` (existing plus newly uploaded URLs, UI limit 10)
- `profilePhoto`, `coverPhoto`

Owner edit writes only:
- `profilePhoto`, `coverPhoto`
- `businessName`, `category`, `country`, `city`, `address`
- `description`, `offerings`, `phone`, `website`
- `photos`, `updatedAt`

The owner edit does not intentionally change `ownerId`, `status`, `verified`, `verificationStatus`, or moderation timestamps. Rules should enforce this with affectedKeys allowlists and immutable ownership, not rely on the UI. Client-side image validation is JPG/PNG/WebP, max 5 MB each, max 10 listing photos; Firestore rules cannot validate Cloudinary upload bytes, MIME type or ownership. The Cloudinary upload flow needs separate server/preset review.

Admin review queries pending businesses and changes approval/rejection fields; verification flow queries `verificationStatus == "pending"` and writes `verified`, `verificationStatus`, `verificationReviewedAt`, `updatedAt`. These moderation fields must be admin-only. The exact approval handler should be retained as a separate explicit allowed-field contract when rules are drafted.

## Messaging and conversation contract

### Conversation creation
- Business conversation ID: `{businessId}_{customerUid}`; document fields include `businessId`, `businessName`, `customerId`, `customerName`, `ownerId`, `ownerName`, `participants`, `lastMessage`, `createdAt`, `lastMessageAt`.
- Member conversation ID: `member_{sortedUid1}_{sortedUid2}`; fields include `conversationType: "member"`, `businessId: ""`, `businessName`, `customerId`, `customerName`, `ownerId`, `ownerName`, `participants`, `lastMessage`, `createdAt`, `lastMessageAt`.
- Creation uses a transaction: if the document already exists it returns it without overwriting. Rules must require exactly two distinct participants, auth.uid among participants, the other participant to match the selected owner/member, and prevent later participant/owner identity changes.

### Message creation and updates
A normal message writes caller-supplied message fields plus `senderId = auth.uid`, `senderName` (up to 100 chars), and `createdAt`. Observed message payload features include:
- text; image/audio `mediaType` and `mediaUrl`; audio `durationSeconds`
- `replyTo` map; `forwarded`, `forwardedFrom`
- missed-call event fields: `callEvent`, `callAudienceUid`, `callDirection`, `callPeerName`, `callType`, `callStatus`, `callId`
- saved state `savedBy` array
- delivery/read arrays `deliveredTo`, `readBy`
- edit fields `edited`, `editedAt`
- deletion fields `deletedForEveryone`, `deletedBy`, `deletedAt`

The client permits sender-only text edits; sender-only delete-for-everyone; participant save/unsave; recipients add themselves to delivered/read arrays; forwarding creates a new message in another conversation. Rules must enforce sender identity and participant membership, constrain field types and lengths, and make each update operation-specific. A broad participant update would permit impersonation, message rewrites, receipt forgery or deletion of another sender's content.

### Conversation metadata
Participant clients update:
- `lastMessage`, `lastMessageAt`, recipient `unreadCounts.{uid}`
- `typingUsers` array (add/remove own UID)
- per-user `unreadCounts.{uid}` (mark read)
- inbox preferences including `archivedBy` and `pinnedBy` arrays

The exact complete update paths for wallpaper, drafts and other per-user preferences still need confirmation. Do not authorize blanket participant updates. Rules must limit changed keys and ensure a participant can only modify their own map entry/array membership.

### Calls and signaling
Call creation writes `conversationId`, `callerId`, `calleeId`, `callerName`, `calleeName`, `participants`, `callType`, `status: "ringing"`, `createdAt`. The client updates call status and timestamps during acceptance/termination; accepted calls also set `acceptedAt`. Incoming-call queries use `participants array-contains auth.uid`.

Signaling uses `calls/{callId}/signaling/{signalId}` documents with `senderId`, `recipientId`, `kind`, `payload`, `createdAt`. Fixed IDs include `offer` and `answer`; dynamic ICE/upgrade signals are also written. Rules need an allowlist of supported kinds, require senderId == auth.uid, recipientId to be the other call participant, validate call membership and restrict payload size/shape. The full ICE payload schema and every supported signal kind need a final pass before rules are coded.

## Critical blockers before rules and tests

1. The client currently supports broad, evolving message maps. A strict schema must be documented for each media/reply/forward/call-event kind, not guessed from the smallest sample message.
2. Conversation metadata uses nested map updates with dynamic keys. Rules must verify only the authenticated participant's own key changes.
3. Call signaling includes SDP and ICE payloads; the exact payload shape and allowed signal kinds are not yet fully catalogued.
4. Business review moderation and listing approval handlers need one final source pass to ensure every allowed admin field is captured.
5. Admin pages still rely on a hard-coded production UID in client code. This is not trusted authorization and must be replaced/confirmed for the isolated project before admin tests.
6. Query/index compatibility has not been run against emulator rules. Rules are not query filters; all public, owner and admin queries must be tested.
7. No Firebase Emulator, browser or security regression tests have been executed.

## Safe next sequence

Finish the remaining exact signal-kind and conversation-preference inventory, confirm the isolated admin authorization design, then author `firestore.rules`, `firestore.indexes.json` and allow/deny emulator tests on this branch only. Review the diff before any deployment approval.
