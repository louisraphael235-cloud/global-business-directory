# GBD communication controls and payload validation audit — Stage 2.4

**Branch:** `gbd-isolated-firebase-dec13`  
**Commit scope:** documentation only. No application source, Firestore rules, data or deployment changed.

## Repository-wide archive and pin check

Searched all JavaScript/HTML application and admin files in this branch for:
- `archivedBy`, `pinnedBy`
- archive/pin action handlers and conversation update calls

Result:
- `archivedBy` and `pinnedBy` are read by `communication.js` for inbox display/filter/sorting.
- `nav-badges.js` reads `archivedBy` to exclude archived conversations from unread counts.
- No write handler or update operation for either field was found in the branch source.
- Therefore these fields are currently read-only from the audited client code. Do not add client write permissions for them in the initial rules.

## Call signaling payloads

Confirmed from `communication.js`:
- `offer`, `answer`, `upgrade-offer`, `upgrade-answer` carry `peerConnection.localDescription.toJSON()` (WebRTC session description object).
- `ice` carries `RTCIceCandidate.toJSON()`.
- Signal document fields: `senderId`, `recipientId`, `kind`, `payload`, `createdAt`.
- Initial offer uses fixed ID `offer`; answer uses fixed ID `answer`; ICE and upgrade signals use auto-generated IDs.
- The call listener ignores own signals and processes remote answer, upgrade-offer, upgrade-answer and ICE kinds.
- On accepted video upgrade, client also updates parent call `callType` to `video`.

Rules design:
- Validate parent call membership and two distinct participants.
- Require senderId == request.auth.uid and recipientId == the other participant.
- Allow only the five observed kinds.
- Require fixed document IDs for offer/answer and generated IDs for the other signal types where feasible.
- Bound payload size and require map shape. Firestore rules cannot fully validate SDP/ICE semantic correctness; strict payload size/type checks plus participant authorization are the practical boundary.
- Prevent a participant from rewriting an existing signal. Signals should be create-only and readable only by call participants.

## Message media and metadata

Confirmed:
- Image messages allow JPG/PNG/WebP client-side, maximum 5 MB.
- Audio messages require audio MIME type, maximum 8 MB; durationSeconds is supplied for voice notes.
- Message creation is batched with conversation preview update. Message fields include caller-provided payload plus senderId, senderName (truncated to 100 chars), createdAt. Media sends include text caption, mediaType, mediaUrl and audio durationSeconds.
- Bulk delete-for-everyone updates text, mediaUrl, mediaType, deletedForEveryone, deletedBy and deletedAt.
- Message edits and save/read/delivery receipt operations are separate update patterns documented in Stage 2.2/2.3.

Rules design:
- Do not trust client MIME/size validation for Cloudinary assets. Cloudinary preset/server controls must enforce allowed types, size, folder and upload authorization.
- Validate mediaType against the allowed values and require mediaUrl to be a bounded HTTPS URL from the expected Cloudinary delivery host/path.
- Validate durationSeconds only for audio and apply a sensible maximum.
- Restrict replyTo to a small bounded map containing only the intended source-message identity/preview fields; do not allow arbitrary nested data.
- Do not allow message senderId or createdAt to be changed after creation.
- The existing conversation lastMessage and lastMessageAt are updated in the same batch as message creation; rules must validate that batch relationship rather than permit arbitrary participant writes to the conversation preview.

## Wallpaper decision still open

The current implementation stores `chatWallpaper` and `wallpaperUpdatedAt` on the shared conversation document. Both participants therefore share one wallpaper choice. This is a product decision, not a rules detail. Keep it shared only if that is intended; otherwise move it into per-user preferences before rules are finalized.

## Current blockers / readiness

- Archive and pin write permissions: none needed until an actual writer exists.
- Isolated admin authorization still unresolved; do not copy production admin UID as a security boundary.
- Legacy field-name compatibility for existing sample documents remains unresolved.
- Exact allowed fields for all admin business/review/support actions still need final confirmation.
- Cloudinary upload security is separate from Firestore.
- No emulator or browser tests have run.

## Next engineering stage

After the product decision on shared wallpaper and the isolated admin authorization plan, draft the initial rules in a deny-by-default style with narrow collection-specific grants. Add emulator tests for participant isolation, sender-only message edits/deletes, recipient-only receipts, owner-only business edits, admin-only moderation, and rejected privilege escalation. Keep all files on this branch and do not deploy without separate approval.
