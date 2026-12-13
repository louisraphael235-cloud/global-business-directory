# GBD Firestore security permission matrix — draft

**Branch:** `gbd-global-social-rebuild-dec13`  
**Status:** policy design only. Not executable rules and not deployed.  
**Depends on:** `GBD-FIRESTORE-COLLECTION-INVENTORY.md` and `GBD-CANONICAL-DATA-MODEL-PROPOSAL.md`.

## Policy matrix

| Data path | Public / signed-in reads | Member writes | Owner / participant writes | Admin writes |
|---|---|---|---|---|
| `users/{uid}` | Owner only | Own profile/preferences, allowlisted fields only | N/A | Only narrowly defined support/admin operations; never client-editable role |
| `publicProfiles/{uid}` | Public profile fields only | Own public bio/name/photo fields; cannot set verification/admin flags | N/A | Verification/public moderation fields |
| `usernames/{handle}` | Public exact lookup | Create own reservation with UID; no overwrite/takeover | N/A | Exceptional repair only |
| `posts/{postId}` | Signed-in users, subject to audience policy | Create own post; edit/delete own post within field allowlist | Business posts only by approved business owner | Moderation action if designed |
| `posts/{id}/comments/{commentId}` | Same visibility as parent post | Create own comment; delete own comment; edit only if product supports it | N/A | Moderation removal |
| `posts/{id}/likes/{uid}` | Same visibility as parent | Create/delete only own like document | N/A | No routine writes |
| `posts/{id}/reposts/{uid}` | Same visibility as parent | Create/delete only own repost document | N/A | No routine writes |
| `communityPosts/{id}` | Published posts only | Create own post; delete own post if supported | N/A | Publish/hide/moderate |
| `communityReports/{id}`, `reports/{id}` | Reporter may read own report status only if product exposes it | Create report with reporter UID bound to auth UID; no self-approval/edit | N/A | Read/review/update status |
| `businesses/{id}` | Public approved listings; owner may read own pending/rejected listing | Create listing with owner UID = auth UID; edit only owner-editable fields | Owner manages own listing, photos and business details | Approve/reject, verification and moderation fields |
| `reviews/{id}` | Approved reviews only; author may read own pending review if needed | Create review with author UID = auth UID and valid business ID; prevent duplicate reviews if required | N/A | Moderate status and admin notes |
| `follows/{id}` | Public counts or permitted relationship checks | Create/delete only when follower UID = auth UID; target must exist | N/A | No routine writes |
| `conversations/{id}` | Participants only | Create with valid participant set and caller included | Only participants may update their own per-user metadata; shared fields tightly restricted | No routine content access unless a documented safety workflow requires it |
| `conversations/{id}/messages/{messageId}` | Conversation participants only | Create only with sender UID = auth UID | Sender may edit/delete own message under strict field and time rules; recipient read-state updates must be scoped to recipient | No default access to private message content |
| `calls/{id}` | Call participants only | Create with caller UID = auth UID and valid recipient/participants | Participants update only permitted call lifecycle fields | No routine writes |
| `calls/{id}/signaling/{signalId}` | Only relevant call participants; ideally sender/recipient-scoped | Create signaling only when auth UID matches sender and caller/recipient belong to parent call | No arbitrary updates; immutable signal documents where possible | No routine writes |
| `accountControls/{uid}` | Target account may read only safe status needed by auth guard | No member writes | N/A | Admin-only create/update |
| `supportReports/{id}` | Reporter may create and read own request if needed | Create with reporter UID = auth UID; no changing admin fields | N/A | Admin-only review, status and reply history |
| `adminActivity/{id}` | Admin-only | No member writes | N/A | Admin-only append; ideally server-side immutable log |

## Important policy details

### 1. Admin authority
The app currently has an admin UID check in client-side code. Firestore rules must independently enforce the trusted admin identity (or a server-managed custom claim). A hidden admin page or client-side UID check is not a security boundary. Never let ordinary clients set `role`, `verified`, `status=approved`, `accountControls`, or admin activity fields.

### 2. Query compatibility
Rules are not filters. A query that could return a forbidden document is rejected, even if the UI later hides that document. Queries for businesses, reviews, posts and reports must include constraints consistent with the rules (for example approved/public status or ownership). We must validate each real query against the final rules.

### 3. Conversation safety
The current messaging module updates many fields on a conversation: unread counts, typing, archive/mute/pin, wallpaper, last-message metadata and other state. Rules must validate changed keys and ensure any per-user map/list change affects only the authenticated participant's own entry. Message operations include edits, deletion-for-everyone, saved messages, media/voice notes and call-event records. Each feature needs a specific contract; do not grant participants unrestricted updates to all message fields.

### 4. Call safety
Call documents and signaling are separate paths. Every operation must verify that the caller is a participant in the parent call. A signaling document's sender must equal auth UID, and its recipient must be a participant in that same call. Validate allowed `kind` values and constrain payload sizes/types. Do not permit users to listen to or write signaling for unrelated calls.

### 5. Storage is separate
Cloudinary/Firebase Storage uploads are not protected by Firestore rules. Upload permissions, file type/size, ownership and deletion need their own review. A Firestore document containing an image URL does not prove the uploader owns that asset.

### 6. Account deletion
The current UI submits a support request and an admin workflow writes account-control and support-report documents. The user must not be able to disable arbitrary accounts or alter admin notes. The process should preserve shared content according to the product policy and separately handle authentication-account deletion.

## Test cases required before rules can be approved

For every collection, test both allowed and denied operations in the Firestore Emulator:
- unauthenticated access
- authenticated non-owner
- authenticated owner
- unrelated user
- conversation participant vs non-participant
- business owner vs another member
- ordinary member vs admin
- attempts to add privileged or unknown fields
- attempts to change another user's UID, status, role, verification, report state or account control
- query that is correctly constrained vs query that could expose forbidden records

## Explicit exclusions from this draft

- This is not a ready-to-paste rules file.
- No broad `allow read, write: if request.auth != null` rule.
- No blanket admin access to private chat content.
- No changes to production Firebase or existing user data.
- Do not publish rules until the code/schema inventory is complete and emulator tests pass.
