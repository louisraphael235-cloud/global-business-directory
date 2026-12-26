# GBD Master Firestore Security Test Matrix

**Review branch:** `review/education-autocomplete-only`  
**Source branch inspected:** `rebuild/gbd-clean-start`  
**Purpose:** Consolidate source-confirmed Firestore write surfaces into a test plan for an isolated emulator run.  
**Safety:** This document does not modify application code, Firestore rules, Firebase production, or deployment settings.

## Status legend

- **Source confirmed:** Client path and/or write payload was inspected.
- **Partial:** Path is known, but a handler, payload, or imported helper still needs inspection.
- **Not production validated:** No row in this matrix should be interpreted as passing against deployed production rules.

## A. Identity, registration and profile

| Feature | Firestore path(s) | Required security test | Source status |
|---|---|---|---|
| Email / Google / phone account initialization | `users/{uid}`, `publicProfiles/{uid}`, `usernames/{handle}` | User may initialize only own records; create/update shape allowlists; cannot reserve another user's handle; provider-specific create shapes accepted. | Source confirmed; see registration audit. |
| Registration completion | `users/{uid}` | Only owner can set permitted registration details and completion flag; cannot change role/admin state. | Source confirmed; see registration audit. |
| Profile save | `users/{uid}`, `publicProfiles/{uid}`, `friendsProfiles/{uid}` | Atomic batch allowed only for owner; private fields excluded from public/friends projections; privacy changes clear stale projections. | Source confirmed; see profile-save audits. |
| Username reservation/change | `usernames/{handle}`, `publicProfiles/{uid}` | Unique reservation; owner identity immutable; cannot claim another member's handle; rename transaction keeps reservation consistent. | Source confirmed; see username matrix. |
| Settings | `users/{uid}`, `publicProfiles/{uid}` | Owner-only preferences/display name; public profile projection restricted; split-write partial failure tested. | Source confirmed; see write-payload audit. |

## B. Business directory and reviews

| Feature | Firestore path(s) | Required security test | Source status |
|---|---|---|---|
| Business listing create/edit | `businesses/{businessId}` | Owner UID fixed to auth.uid; create status pending; owner cannot self-approve, self-verify, or transfer ownership. | Partial payload; full edit contract remains to inspect. |
| Business media/gallery | `businesses/{businessId}` | Only owner updates allowed media fields; cannot change approval/verification/owner fields. | Source confirmed at high level. |
| Business activity post | `posts/{postId}` | Approved owner only; authorType/businessId/authorId consistent with trusted business record. | Source confirmed. |
| Business follow | `follows/{followerUid}_business_{businessId}` | Follower UID must equal auth.uid; target business exists; cannot forge another follower. | Source confirmed. |
| Business review | `reviews/{businessId}_{uid}` | Reviewer UID fixed to auth.uid; rating/comment validated; initial status pending; reviewer cannot moderate own review. | Source confirmed. |
| Admin verification/moderation | `businesses/{businessId}`, `reviews/{reviewId}` | Admin-only allowlisted status transitions; ordinary owner/reviewer denied. | Source confirmed. |

## C. Feed, community, follows and favorites

| Feature | Firestore path(s) | Required security test | Source status |
|---|---|---|---|
| Publish/edit/delete feed post | `posts/{postId}` | Create author fixed to auth.uid; only owner edits/deletes; strict content/media limits; cannot create business-authored post without approved ownership. | Create/edit/delete paths confirmed; exact edit allowlist needed. |
| Like/unlike | `posts/{postId}.likes` | Caller can change only own array membership; unrelated post fields and other members' reactions immutable. | Source confirmed. |
| Save/unsave feed post | `posts/{postId}.savedBy` | Caller can change only own savedBy membership; no unrelated fields altered. | Source confirmed. |
| Comments | `posts/{postId}/comments/{commentId}` | authorId fixed to auth.uid; parent post exists; text bounded; cannot impersonate. | Source confirmed. |
| Reposts | `posts/{postId}/reposts/{uid}` | Document ID and authorId must equal auth.uid; member can delete only own repost. | Source confirmed. |
| Follow/unfollow member | `follows/{followerUid}_user_{targetUid}` | Follower fixed to auth.uid; target valid; cannot forge follower identity. | Source confirmed. |
| Feed reports | `communityReports/{reportId}` | reporterId fixed to auth.uid; reason bounded; initial pending status; admin-only moderation. | Source confirmed. |
| Saved member photos | `favorites/{favoriteId}` | userId fixed to auth.uid; type photo allowlisted; owner-only delete; validate URL/owner. | Source confirmed. |
| Saved community posts | `favorites/{uid}_community_{postId}` | userId fixed to auth.uid; type exactly `communityPost`; postId and ownerId validated; snapshot fields bounded; createdAt server timestamp; owner-only delete. | Source confirmed in `community.html`; deterministic document ID. |
| Community posts | `communityPosts/{postId}` | author fixed to auth.uid; resolve policy for client setting status published; only author/admin permitted updates. | Create payload confirmed; moderation policy decision required. |
| Community reports/moderation | `communityReports/{reportId}`, `communityPosts/{postId}` | Admin-only moderation; reporter cannot set reviewed state. | Source confirmed. |

## D. Messaging and calls

| Feature | Firestore path(s) | Required security test | Source status |
|---|---|---|---|
| Conversation creation | `conversations/{conversationId}` | Only intended customer/member and business owner; participants match trusted business/member data; no participant injection. | Source confirmed. |
| Send message | `conversations/{id}/messages/{messageId}` | Sender equals auth.uid; caller is participant; strict field allowlist and content/media validation. | Source confirmed. |
| Inbox preview/unread | `conversations/{id}` | Caller may update only permitted preview and recipient unread fields; no other participant's unread count or identity. | Source confirmed; separate write can fail after message save. |
| Typing/archive/mute/pin | `conversations/{id}` | Own UID only in arrays/maps; cannot alter other participant's state. | Source confirmed. |
| Wallpaper | `conversations/{id}` | Validate allowed value/media URL; decide whether setting is per-user rather than shared. | Source confirmed; design issue. |
| Hide/delete message | `conversations/{id}/messages/{messageId}` | Participant-only; bind hiddenFor/deletedBy to auth.uid; sender/content immutable except permitted edit/delete path. | Partial; exact delete-for-everyone policy needs confirmation. |
| Saved message | `conversations/{id}/messages/{messageId}.savedBy` | Participant may change only own UID membership; no message content mutation. | Source confirmed. |
| Block/unblock | `users/{uid}.blockedUsers` | Only owner updates own block list; validate UID values. | Source confirmed. |
| Contact report | `reports/{reportId}` | reporterId fixed to auth.uid; participant and conversation verified; status not client-controlled. | Source confirmed. |
| Call create/update | `calls/{callId}` | Caller equals auth.uid; callee is other participant; valid call-state transitions only. | Source confirmed. |
| Call signaling | `calls/{callId}/signaling/{signalId}` | Sender equals auth.uid and participant; recipient is other call participant; payload schema/size bounded. | Source confirmed. |
| Call history | `conversations/{id}/messages/call-{callId}-{role}` | Validate referenced call, participant, audience and outcome; prevent fabricated completed call events. | Source confirmed. |

## E. Administration, support and site configuration

| Feature | Firestore path(s) | Required security test | Source status |
|---|---|---|---|
| Account controls | `accountControls/{uid}` | Admin-only; disabledBy fixed to admin auth UID; ordinary member denied. | Source confirmed. |
| Admin activity | `adminActivity/{id}` | Admin-only; adminUid fixed to auth.uid; validate event shape. | Source confirmed; logging is best effort in client. |
| Categories | `directoryCategories/{id}` | Admin-only create/update/delete; validate names and uniqueness policy. | Source confirmed. |
| Announcements | `siteAnnouncements/{id}` | Admin-only; validate title/message/status; createdBy fixed to admin UID. | Source confirmed. |
| Support reports | `supportReports/{id}` | Member can create only own report; admin-only status/reply history updates. | Source confirmed. |
| Admin community moderation | `communityPosts/{id}`, `communityReports/{id}` | Admin-only delete/review fields; ordinary members denied. | Source confirmed. |

## F. Emulator test execution order

1. Load the **exact deployed production rules** as an isolated emulator baseline. Do not substitute `firestore.rules.candidate` or `firestore.rules.review-fixture`.
2. Seed test users: ordinary member A, ordinary member B, business owner, unrelated outsider, and admin identity with the same claims/UID strategy actually used in production.
3. Run positive owner tests first: registration, profile save, username, business create, feed post, comments, follows, favorites, messaging and calls.
4. Run negative cross-user tests: impersonation, editing another user's document, changing owner/author IDs, reading another participant's private data, and altering another user's array membership.
5. Run admin-boundary tests: member cannot approve/verify businesses, moderate reviews, disable accounts, publish announcements or write admin activity.
6. Run privacy transition tests: Public → Friends → Only me must not leave stale personal details in public or friends projections.
7. Run partial-failure tests: profile multi-document batch; message success with preview failure; display-name sequential-write failure; best-effort admin logging.
8. Record each case as PASS, FAIL, or BLOCKED with exact emulator output and rule line references. Do not mark a case passed from static inspection alone.

## G. Known blockers before a meaningful production compatibility verdict

- Exact live production Firestore rules must be copied from Firebase Console into an isolated local/emulator baseline. They are not present at `firestore.rules` in the reviewed production source branch.
- Existing nine emulator tests pass only against the isolated review fixture; they are not production compatibility evidence.
- Presence preference and live connection records use Firebase Realtime Database (`presenceSettings/{uid}` and `presence/{uid}/connections`), not Firestore; they require a separate Realtime Database rules audit.
- Business listing full edit payload and several imported helper paths need further inspection.
- Message delete-for-everyone policy and community post immediate-publish policy need product decisions.
- Some source inventory rows are partial; dynamic/imported write helpers still require checking.

**Current result:** This is the consolidated source-derived test plan, not a rules pass/fail report. No production changes or deployments were made.


## H. Newly closed source gaps

- **Saved community-post favorite:** `community.html` creates deterministic `favorites/{user.uid}_community_{postId}` with `userId`, `type: "communityPost"`, `postId`, `ownerId`, `authorName`, `title`, `text`, `imageUrl`, `originalCreatedAt`, and server `createdAt`. It deletes the same favorite document to unsave. The security test must bind the document ID to authenticated UID and referenced post ID, verify the caller is saving a real published community post, validate snapshot fields against the source post, and prevent arbitrary forged snapshots.
- **Online-status preference:** `settings.html` calls `setOnlineStatusPreference(uid, enabled)`. `presence.js` writes Firebase Realtime Database at `presenceSettings/{uid}` with `{showOnlineStatus: boolean}`. Live presence connections are under `presence/{uid}/connections`. This is outside Firestore and must not be counted as a Firestore test; create a separate RTDB rules audit.
- **Community publishing:** `community.html` writes `communityPosts/{autoId}` with `userId`, `authorName`, `authorPhoto`, `text` (max 2,000 chars), `imageUrl`, `status: "published"`, `createdAt`, and `updatedAt`. This confirms the immediate-publish client contract. Product decision remains whether publication should be moderated before public display; if not, rules must strictly constrain the author and payload while denying privileged fields.
