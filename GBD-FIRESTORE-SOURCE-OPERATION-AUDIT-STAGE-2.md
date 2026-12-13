# GBD Firestore source-operation audit — Stage 2

**Branch:** `gbd-isolated-firebase-dec13`  
**Status:** source inspection only; not security approval.  
**Environment:** isolated rebuild branch. No Firebase rules or data were changed.

## Scope

Reviewed the application and administrator modules for Firestore reads, queries, listeners, creates, updates, deletes, transactions and batched writes. This addendum extends the collection inventory and permission matrix. It does not claim that every runtime path has been tested.

## Newly confirmed collection coverage

The source uses the following paths. Collections absent from the earlier inventory are marked **newly identified**.

| Path | Observed operations and implications |
|---|---|
| `directoryCategories/{id}` — newly identified | Admin settings reads all categories; creates documents with name, description, createdAt and updatedAt; updates name/description/updatedAt; deletes categories. Must be admin-only. |
| `siteAnnouncements/{id}` — newly identified | Admin settings reads all announcements; creates title, message, status, timestamps and createdBy; toggles published/draft; deletes. Must be admin-only for writes; public read policy must be decided and constrained to published announcements if the public app consumes them. |
| `posts/{postId}` | Feed queries ordered by createdAt with pagination and a live listener. Owner edits text/editedAt and deletes post. Likes are stored as a UID array and changed with arrayUnion/arrayRemove. Post comments and reposts are nested paths. A post report is written to communityReports. |
| `posts/{postId}/comments/{commentId}` | Reads ordered by createdAt; creates authorId, authorName, authorPhoto, text and createdAt. No edit/delete UI was observed in this feed path. |
| `posts/{postId}/reposts/{uid}` | Reads collection; creates/deletes a document keyed by the current UID with authorId, authorName and createdAt. Rules should bind document ID and authorId to auth.uid. |
| `communityPosts/{id}` | Public feed query requires status == published and orders by createdAt. Create uses userId, authorName, authorPhoto, text, imageUrl, status=published, createdAt and updatedAt. Owner can delete own post. Admin community page reads all records and moderates them. |
| `communityReports/{id}` | Create-only reporter flow observed with postId, postOwnerId, reporterId, reporterName, reason, status=pending and createdAt. Admin community page reads reports and performs moderation. Reporter identity must be auth.uid; reporter must not set or alter review outcome. |
| `businesses/{id}` | Owner listing query; create/update listing details and photos; public approved-listing query; business detail reads; admin review reads pending listings and verification requests. Admin changes status/verified/verificationStatus and review timestamps. Approval and verification fields must never be client-owner writable. |
| `reviews/{id}` | Public business detail reads only records constrained by businessId and status=approved. Admin review reads status=pending and moderates. Exact create schema and duplicate-review policy still require a focused source pass before rules are written. |
| `follows/{id}` | Follow/unfollow uses deterministic IDs for member/business targets and stores followerId, targetId, targetType and createdAt. Counts and inbox notifications query by followerId or targetId. Rules must bind followerId to auth.uid and validate target type/identity. |
| `conversations/{id}` | Conversation reads and listeners; participant-scoped inbox queries; updates for typingUsers, wallpaper, last-message metadata and per-user state. Rules cannot permit unrestricted participant updates to shared conversation fields or another participant's map entry. |
| `conversations/{id}/messages/{messageId}` | Message create, read, batched deletion-for-everyone updates, savedBy queries, read/receipt and call-event handling. More detailed field-level contracts remain a blocker for rules. |
| `calls/{id}` | Create and update call lifecycle (status, callType, acceptedAt, updatedAt); incoming-call queries constrained by participants array-contains auth.uid; listeners read call state. Every read/write must verify membership. |
| `calls/{id}/signaling/{signalId}` | Signaling writes include senderId, recipientId, kind, payload and createdAt; some offer/answer paths use fixed document IDs. Rules must validate participants, sender identity, recipient membership, allowed kinds and payload bounds. |
| `users/{uid}` | Private profile/preferences and blockedUsers are read/updated. Account controls are a separate path. Only owner-editable fields should be accepted; block-list changes must not let a user alter another user's document. |
| `publicProfiles/{uid}` | Public profile lookup, directory/discovery reads and profile synchronization. Current app code uses userId, username, displayName, profilePhoto, coverPhoto, bio and updatedAt in its canonical proposal; older/sample documents have different names. |
| `usernames/{handle}` | Username reservation uses a transaction and candidate document reads. Reservation must be create-only for the signed-in UID, with no takeover or overwrite by another account. |
| `accountControls/{uid}` | Auth guard reads the current user's control document. Admin members page reads controls and writes active/disabled status, reason, disabledAt, disabledBy and updatedAt. Must be admin-write-only; user reads should expose only the minimum safe status. |
| `adminActivity/{id}` | Admin modules append action/details/admin identity/createdAt and read activity. Client-side admin UID checks are not sufficient; rules need independent trusted admin authorization. |
| `supportReports/{id}` | Admin review page reads and updates support reports; member support/account-deletion submission is part of the product flow. Exact member create fields and reply-history schema still need a focused pass. |
| `reports/{id}` | Messaging contact-report collection is referenced in the communication module; exact report schema and admin workflow need a focused pass. |

## Important implementation details and blockers

1. **Admin identity is not yet safe for isolated testing.** Several admin pages still contain the production administrator UID as a client-side constant. This is not a security boundary. Do not grant admin rights in Firestore rules based solely on a UID copied from a production project. Decide and verify the isolated project's admin identity or use server-managed custom claims before enabling admin writes.
2. **The source still has schema drift.** Existing data samples use legacy names such as `authorUid`, `fullName`, `photoURL` and `coverPhotoURL`; current application code/proposal uses `authorId`, `displayName`, `profilePhoto` and `coverPhoto`. No bulk rename is authorized. Rules need an explicit compatibility policy after every read/write path is reconciled.
3. **The main-post likes array is a concurrency and scale concern.** Rules can validate the change, but an unbounded array of user IDs is not a robust long-term like model. A per-user `likes/{uid}` subcollection would be safer to scale, but migration and UI changes must be planned together.
4. **Messaging requires per-field rules.** Participants currently update shared conversation documents for typing, wallpaper, last-message metadata and per-user state. A blanket participant update rule would allow identity swaps or changing another participant's state. Message deletion-for-everyone, saved messages, receipts, media and call-event messages also need explicit contracts.
5. **Call signaling requires strict validation.** Membership in the parent call alone is not enough; senderId must equal auth.uid, recipientId must be another participant, and kind/payload must be bounded and validated.
6. **Business listing creation and owner updates must be separated from moderation.** Owners may edit allowed business profile fields and photos, but cannot self-approve, self-verify, alter ownerId or write admin review fields.
7. **Image uploads are not governed by Firestore rules.** Current code uploads media to Cloudinary and stores secure URLs. Cloudinary upload preset, folder restrictions, file-size/type checks and asset ownership require separate review.
8. **Admin settings collections were omitted from the earlier collection inventory.** `directoryCategories` and `siteAnnouncements` must be added to the security matrix before any rules file is authored.
9. **Query compatibility remains unverified.** Firestore rules are not filters. Every public/owner/admin query must be tested against the final rules and required indexes.
10. **No emulator or browser tests have been run.** This source audit is not evidence that current rules permit intended operations or deny attacks.

## Safe next sequence

- Complete focused field-level audits for reviews, supportReports, reports, business ownership/moderation, and every message operation.
- Resolve isolated admin authorization without copying production privileges.
- Agree on compatibility handling for legacy field names and sample data.
- Then author rules and indexes on this branch only, add emulator allow/deny tests, and review the complete diff.
- Do not deploy rules, publish a preview, modify production, or migrate user data without a separate explicit approval.
