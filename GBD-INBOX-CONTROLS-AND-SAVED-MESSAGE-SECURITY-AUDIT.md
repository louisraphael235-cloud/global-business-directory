# GBD Inbox Controls and Saved-Message Security Audit

Branch: `gbd-global-social-rebuild-dec13`

Status: source-only audit. No application implementation, Firebase rules, production data, or service configuration was changed.

## 1. Saved-message retrieval

The `showSavedMessages()` function loops over every conversation already loaded into the signed-in user's inbox and queries each nested messages collection with `savedBy array-contains currentUid`. It then builds a saved-message list and allows the user to open the original conversation and jump to that message.

Security and reliability requirements:
- Every conversation query and nested message query must be authorized for a current participant. The client-side inbox list is not an authorization boundary.
- The saved state is currently stored on the shared message document. Both participants can potentially observe that a message was saved unless the data model/rules are redesigned. Prefer a per-user saved-message collection or subcollection if saved state is intended to be private.
- The function performs one query per conversation. This can become expensive and slow for large inboxes; a per-user saved-message index is a better scalable design.
- Deleted messages remain in the saved result and display “This message was deleted”. Define whether deleted messages should remain as tombstones in saved history and whether media URLs are cleared/invalidated.
- Add tests for nonparticipants, deleted messages, stale conversation membership, and attempts to save/unsave another user's saved state.

## 2. Bulk deletion and selection

The message selection UI selects visible chat bubbles and bulk-deletes selected IDs in batches of up to 400. It filters selected IDs through `ownMessageIds` before issuing updates.

Requirements:
- `ownMessageIds` is only a client-side filter. Firestore rules must independently verify sender ownership for every message update.
- A batch containing one unauthorized message must fail atomically; the UI must preserve the selection and explain partial-progress behavior accurately.
- Confirm that the IDs in `ownMessageIds` are refreshed on every conversation switch and message snapshot. Stale IDs must not be relied upon for security.
- Bulk deletion must use the same one-way deletion transition as single-message deletion and must not permit call-event or already-deleted messages to be rewritten.

## 3. Inbox-wide mark-as-read

The `markAllInboxRead()` action iterates over the signed-in user's non-archived conversations with unread counts and updates `unreadCounts.<currentUid>` to zero.

Requirements:
- Rules must allow only the authenticated user's own unread-count entry to change, not the entire map or another participant's entry.
- Each target conversation must independently authorize the user as a participant.
- Test concurrent incoming messages during mark-all-read; a stale client update should not erase a newer unread count without a deliberate product decision.
- Consider a per-user last-read timestamp or cursor rather than a mutable aggregate count as the source of truth.

## 4. Blocking and reporting

The client reads the current user's `users/{uid}.blockedUsers` list and toggles the peer UID using array operations. The block check disables message composer and call controls in the UI. Reporting creates a `reports` document containing type, reported UID, reporter UID, conversation ID, reason, status, and timestamp.

Requirements:
- User profile rules must ensure only the owner can modify their own block list and only add/remove their own chosen peer UID, with bounded list size and valid UID values.
- Blocking must be enforced in message/call creation rules or trusted server logic. Disabling controls in the browser alone does not stop a modified client from sending.
- Reporting rules must bind `reporterId` to the authenticated UID, validate the reported account and conversation relationship, enforce reason length and allowed fields, and prevent clients from setting privileged review outcomes.
- Admin-only status changes and report review fields must be separately protected.
- Decide whether blocking is mutual, one-way, or also prevents receiving messages/calls; enforce the chosen behavior consistently.

## 5. Conversation export

The client exports all messages returned from the active conversation's ordered message query, including message text and Cloudinary media URLs in the generated text file.

Requirements:
- Firestore rules must enforce participant-only reads for the entire message query.
- Warn users that exported files may contain sensitive conversation content and attachment URLs; do not export content from inaccessible or deleted media.
- Consider whether deleted messages should export only a tombstone and whether export should omit private metadata.
- Test that nonparticipants cannot export by querying the underlying collection.

## 6. Inbox query and per-user controls

The inbox loads conversations with `participants array-contains currentUid`. The source also uses per-user fields such as `unreadCounts`, `archivedBy`, `pinnedBy`, and `mutedBy` in rendering and filtering.

Requirements:
- Rules must permit participant-scoped queries while denying access to nonparticipant conversations.
- Each user's archive, pin, mute, unread and saved preferences must be independently writable only by that user.
- Do not allow one participant to remove or overwrite another participant's preference.
- A shared conversation document with several mutable per-user maps/arrays is harder to secure than a `conversationMembers/{uid}` subdocument for each participant. Consider migrating preferences to that structure.

## 7. Implementation gate

Before writing Firestore rules, complete a full write-operation inventory across all modules and HTML pages, not just `communication.js`. In particular:
- enumerate every conversation/message writer, including settings, call events, notification-related writes and admin tools;
- confirm the full field allowlist for each create/update operation;
- inspect Cloudinary upload preset restrictions and the actual asset delivery policy;
- define whether saved messages and chat wallpapers are private per-user or shared;
- define retention and export behavior for deleted messages and call events;
- write positive and negative emulator tests for every permission path.

This is a source review, not proof of runtime behavior. No Firebase CLI, emulator, browser test, or production request was run. No app code, rules, indexes, Cloudinary configuration, Worker configuration, Firebase data, or production deployment was changed.
