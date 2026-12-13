# GBD final communication contract addendum — Stage 2.3

**Branch:** `gbd-isolated-firebase-dec13`  
**Status:** source-confirmed addendum; not a rules file.

## Exact call states and signal kinds found

Call documents are created with `status: "ringing"`. Client transitions observed:
- `ringing → accepted` with `acceptedAt` and `updatedAt`
- `ringing/accepted → rejected` when the callee declines
- call cleanup/end paths write `status: "ended"` and `updatedAt`

The client writes signaling kinds:
- `offer` (fixed document ID `offer`)
- `answer` (fixed document ID `answer`)
- `ice` (dynamic document)
- `upgrade-offer` (dynamic document)
- `upgrade-answer` (dynamic document)

Every signal has `senderId`, `recipientId`, `kind`, `payload`, `createdAt`. The offer/answer and upgrade payloads use WebRTC session-description JSON. ICE payload details still need exact validation against the signal handler before writing rules. No other signal kinds were found in the source scan.

## Exact conversation-level preference and state fields found

Conversation document updates include:
- `typingUsers`: arrayUnion/arrayRemove of the current UID
- `unreadCounts.{uid}`: increment or set to zero for the current recipient/participant
- `chatWallpaper`, `wallpaperUpdatedAt`: wallpaper selection; photo wallpaper URL can be a Cloudinary URL
- `lastMessage`, `lastMessageAt`: updated when sending/editing/forwarding
- `archivedBy`, `pinnedBy`: read by inbox rendering; this source scan has not yet found their write handlers, so do not authorize them until those exact handlers are located.

Message document update fields confirmed:
- sender edit: `text`, `edited`, `editedAt`
- sender delete-for-everyone: `text`, `mediaUrl`, `mediaType`, `deletedForEveryone`, `deletedBy`, `deletedAt`
- save/unsave: `savedBy` array add/remove own UID
- recipient receipts: `deliveredTo`, `readBy` array add own UID

## Security design consequences

1. Call creation must prove that the caller and callee are exactly the two participants of the referenced conversation, that callerId equals auth.uid, and that the call type is from the supported set. Only participants can read the call or its signaling.
2. Call status transitions must be role- and state-aware: only the callee may accept/reject; only a participant may end; no client may rewrite callerId, calleeId, participants or callType.
3. A signal sender must be auth.uid and a call participant; recipient must be the other participant; signal kind must be one of the five values above; document IDs for offer/answer should be fixed as expected. Payload size and structure need bounded validation.
4. A participant can only alter their own unread-count key and their own membership in typingUsers. Message senders alone can edit/delete their message. A participant saving a message can only add/remove their own UID in savedBy. A recipient can only add their own UID to deliveredTo/readBy.
5. Do not permit `archivedBy` or `pinnedBy` updates until their actual write code is found and the exact per-user semantics are documented.
6. The shared conversation `lastMessage` preview should not be freely writable by either participant. Ideally update it in the same message batch with rules validating message linkage and sender; a backend-managed projection is safer if rule validation becomes too complex.
7. `chatWallpaper` is currently shared on the conversation, so either participant can overwrite the other participant's chosen wallpaper. This is a product/privacy design choice to resolve: keep shared wallpaper with explicit participant write access, or move wallpaper to per-user preferences before rules are finalized.

## Current readiness

The core source field inventory is materially improved, but rules are still not safe to author without:
- locating archive/pin handlers (if present in another script/module);
- completing ICE candidate payload inspection and message media/reply/forward bounds;
- resolving isolated administrator authorization and legacy document field compatibility;
- deciding shared versus per-user wallpaper semantics.

No Firestore rules, indexes, tests, data migrations, or deployments were created or changed in this stage.
