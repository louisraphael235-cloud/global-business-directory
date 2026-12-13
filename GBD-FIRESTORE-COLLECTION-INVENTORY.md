# GBD Firestore collection and operation inventory

**Branch:** `gbd-global-social-rebuild-dec13`  
**Purpose:** map the existing app's Firestore operations before defining canonical schemas and security rules.  
**Scope:** source inspection only. No app or Firebase rules changes in this inventory.

## Collections found in the inspected pages/modules

| Collection | Current use found in source | Current rules supplied in chat |
|---|---|---|
| `users` | Account/profile data, settings preferences, blocked users | Present, but strict field allowlist conflicts with current writes |
| `publicProfiles` | Public member profile data and discovery | Present, but strict field allowlist conflicts with current writes |
| `usernames` | Username reservation | Present; username creation path exists |
| `posts` | Main mixed feed and business updates | Present, but current post schema and likes/comments/reposts conflict |
| `communityPosts` | Separate community publishing feed | No rule; denied by default |
| `communityReports` | Reports against community posts | No rule; denied by default |
| `follows` | Member and business follows | No rule; denied by default |
| `businesses` | Business listings, profile photos, gallery, owner updates, verification | No rule; denied by default |
| `reviews` | Customer business reviews and admin moderation | No rule; denied by default |
| `conversations` | Inbox membership, unread counts, typing, pin/archive, wallpaper metadata | Present, but updates are entirely denied |
| `conversations/{id}/messages` | Chat messages | Present, but only simple text create/read is allowed; existing feature set is broader |
| `reports` | Messaging contact reports | No rule; denied by default |
| `calls` | Voice/video call session documents | No rule; denied by default |
| `calls/{id}/signaling` | WebRTC offer/answer/ICE and video-upgrade signaling | No rule; denied by default |
| `accountControls` | Admin account disable/closure controls, read by auth guard | No rule; denied by default |
| `adminActivity` | Admin audit trail | No rule; denied by default |
| `supportReports` | Member support and account-deletion requests; admin review/replies | No rule; denied by default |

Additional nested paths and fields are used by the communication module. This inventory is a source-code discovery list, not a final schema specification.

## Important operation details

- `home.html`: creates main posts with `authorId`, author display fields, `text`, location fields, `images`, `likes`, `createdAt`, and other metadata. It mutates post `likes` arrays; writes nested comments, reposts and community reports.
- `community.html`: creates `communityPosts` and `communityReports`.
- `account.html`, `settings.js`, `member.html`: write user and public-profile documents using fields not allowed by the supplied rules.
- `member.html`, `businesses.html`, `business.html`, `admin/review.html`: create/update business listing, photos, approval and verification fields; review creation/moderation also occurs.
- `public-member.html` and `business.html`: follow/unfollow records in `follows`.
- `communication.js`: creates and updates calls and signaling, reports, user block lists, conversation metadata and message-related state.
- `auth-guard.js`: reads account controls and updates call state for incoming-call handling.
- `admin/review.html`: admin workflows write `adminActivity`, `businesses`, `reviews`, `supportReports`, and `accountControls`.

## Critical security implication

The supplied rules' final catch-all denies every collection not explicitly matched. Therefore the collections above that lack a match are denied by design. Do not solve this with a broad authenticated-user read/write rule. Each collection needs ownership, participant, business-owner, or admin checks appropriate to its operations.

## Next design milestone

Prepare a canonical schema and permission matrix before implementation:
1. User private profile vs public profile vs preferences.
2. Main posts vs community posts vs business posts, including actual post location and audience visibility.
3. Comments, likes, reposts, reports and reviews.
4. Business ownership, pending/approved status, verification and admin-only moderation.
5. Conversation membership and per-member metadata; message creation/edit/delete/read state; call sessions and signaling.
6. Support requests, account controls and admin audit events.
7. Global Reach preference stored separately from actual user/post location and privacy.

No production changes or deployment are authorised by this inventory.