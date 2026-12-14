# GBD Firestore security rules — isolated review test plan

**Status: DRAFT — NOT RUN.** This checklist is a release gate, not evidence that tests passed.
**Target:** isolated Firebase project gbd-rebuild only.
**Production:** do not publish these rules to global-business-director-7b2ee.

## Important notes

- Administrator access requires Firebase Authentication custom claim admin: true. A client-side UID, email, or role field is not trusted. Claim provisioning is not verified.
- Client-created missed-call event messages are intentionally denied until a trusted backend can validate a genuine unanswered call.
- Firestore rules are not query filters. Every list query must constrain results so every returned document is authorized.
- Rules do not validate Cloudinary file contents, ownership, file size, or media safety.
- App/rules schema differences remain; see compatibility checklist.
- The latest rules draft deliberately denies client conversation-document updates and client receipt/saved-state array updates until a safer per-user or trusted-backend design is implemented.
- Public profile directory list queries must include `where('discoverable', '==', true)`. Public profile documents must contain a boolean `discoverable` field.
- Follow-list queries are limited to documents whose `followerId` equals the signed-in UID; public follower counts need a trusted aggregate.
- The indexes file is deliberately empty pending emulator and query-error verification.

## Test setup

1. Use Firebase Emulator Suite with the isolated project configuration only.
2. Use Firebase Rules Unit Testing with unauthenticated, ordinary-user, blocked-user, disabled-user, and custom-claim administrator contexts.
3. Seed synthetic users, businesses, conversations, posts, calls, and reports only.
4. Run the tests against this exact candidate rules file.
5. Record emulator version, test command, date, and full results before release review.

## Required allow/deny matrix

| Area | Allow | Deny |
|---|---|---|
| User profile | Owner creates/reads own profile and updates permitted fields | Other user reads private user doc; role promotion; owner deletes profile |
| Public profile | Public reads only `discoverable == true` profiles; owner reads/updates own profile | List query omits discoverable constraint; private profile is publicly readable; owner edits another profile |
| Username | Owner reserves valid unique username | Duplicate update, listing usernames, reserving for another UID |
| Business | Owner creates pending listing and edits permitted fields; public reads approved listing | Owner changes ownerId/status/verification; public reads pending listing |
| Reviews | Signed-in user submits pending rating 1–5 for approved business | Forged reviewer, invalid rating, review for unapproved business, client approval |
| Follows | Owner creates/deletes own correctly keyed follow; owner lists own following edges | List query is not constrained to signed-in followerId; self-follow, forged followerId, blocked target, invalid target |
| Posts | Signed-in author creates; author edits own content; user likes/unlikes | Forged author, non-owner edits, oversized content/photo list, anonymous feed read |
| Comments/reposts | Signed-in user creates own comment/repost | Forged author, unauthorized edit/delete, blocked relationship |
| Community posts | Signed-in author creates published post; public reads published post | Public reads unpublished post; forged author; client moderation |
| Community reports | Reporter creates own report | Reporter changes status; non-admin reads reports |
| Conversations | Exactly two participants create/read conversation | Nonparticipant reads; blocked pair creates; participant list changes; client attempts any conversation-document update (currently denied) |
| Messages | Participant creates own valid message; original sender edits permitted fields | Nonparticipant reads/writes; forged sender; blocked pair; arbitrary fields; client hard delete; client changes savedBy/readBy/deliveredTo arrays (currently denied) |
| Calls | Caller creates call for conversation peer; participants read/update permitted state | Nonparticipant reads; caller spoofing; blocked peer; forged participants; client deletes |
| Signaling | Participant sends permitted signal to other participant | Nonparticipant access; sender spoofing; recipient outside call; invalid kind |
| Reports/support | Signed-in user submits own report/request | Client reads or modifies reports; forged reporter; non-admin review |
| Admin | Custom-claim admin moderates protected collections | UID/email/client role without admin claim |
| Default deny | No unmatched path grants access | Any unlisted collection/subcollection is accessible |

## Specific edge cases

- Disabled account: test every write path, including nested messages, likes, comments, follows, reviews, calls, and reports.
- Blocks: test both directions for member messages, calls, comments, and follows.
- Conversations: test participant ordering and exactly-two-participant constraint. Confirm all client updates to shared conversation documents are denied until preview/unread updates and typing/archive/mute/pin/wallpaper preferences are redesigned. Move wallpaper and other personal settings to per-user documents.
- Public profiles: verify discoverable is a boolean on every publicProfiles document; test owner toggling discoverability and directory queries that include the discoverable equality filter. Confirm private profiles cannot appear in public list queries.
- Follows: verify following-list queries include followerId == current UID. Confirm follower-count screens use a trusted aggregate rather than listing all follow documents.
- Messages: test text, image, audio, forwarding, sender edit, and soft delete-for-everyone. Confirm client writes to savedBy, deliveredTo, and readBy are denied until moved to per-user documents or trusted backend operations.
- Calls: test ringing → accepted/rejected/ended and accepted → ended; reject illegal transitions, participant spoofing, and all client attempts to change callType. Implement video-upgrade request/accept/decline as a separately validated state machine before enabling it.
- Signaling: test offer, answer, ICE, upgrade-offer, and upgrade-answer from both sides.
- Missed calls: confirm client-created history is denied.
- Queries: test every real query with matching and nonmatching documents. Rules do not filter unauthorized documents out of query results.
- Batches: test message creation and conversation preview/unread updates atomically.

## Known app compatibility work before release

1. Profiles use displayName, profilePhoto, coverPhoto, and userId in public profile documents. Verify every write path and owner UID.
2. Settings currently store preferences.profileVisible on users, while the revised publicProfiles rule reads a `discoverable` boolean from publicProfiles. Update profile create/update/settings flows to keep this field synchronized, and make directory queries filter on discoverable == true.
3. Posts use authorId, images, and a likes array. Confirm exact create/edit payloads and owner-only changes.
4. Messaging uses richer payloads, receipts, savedBy, edits, soft deletion, forwarding, and conversation metadata. Current rules deny client conversation-document updates and client receipt/saved-state array changes; implement per-user state documents or trusted backend updates before restoring these features.
5. Wallpaper is currently stored on a shared conversation document; move it to per-user state for privacy. The current rules deny all client conversation-document updates, including preview/unread/typing/archive/mute/pin changes, until a secure design is implemented.
6. Call lifecycle and signaling must be tested against actual client payloads. Video upgrade still needs an explicit accept/decline handshake.
7. Missed-call events must be written by a trusted backend, not trusted from the client.
8. Provision and verify administrator custom claims using a trusted Admin SDK environment.
9. The public JavaScript contains a TURN credential/API key. Rotate it and deliver short-lived credentials from a protected service.
10. These Firestore rules do not change database.rules.json; audit Realtime Database presence separately.

## Indexes

firestore.indexes.json intentionally contains no composite indexes yet. The publicProfiles directory query must filter on discoverable == true; follows list queries must constrain followerId to the current UID. Run exact app queries against the isolated emulator/project, collect required-index errors, and add only verified definitions. Known query families include posts ordered by createdAt, approved businesses, reviews by businessId/status, community posts by status/createdAt, conversations and calls by participants, and saved messages by savedBy.

## Release gate

Do not deploy until rules compile and the full automated suite passes on the isolated project; query authorization and indexes are verified; app schema and call/message lifecycle issues are resolved; a reviewer inspects the complete diff; and the owner separately approves any production rules publication.
