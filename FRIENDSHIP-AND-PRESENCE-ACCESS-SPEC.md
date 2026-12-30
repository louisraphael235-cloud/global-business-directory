# Friendship and Online Presence Access Specification

**Status:** Design proposal only — not implemented  
**Target branch:** `review/firestore-rules-hardening-v2`  
**Environment:** GBD review work only. No production changes, Firebase deployments, or live data changes are authorized by this document.

## 1. Confirmed product decision

Online status is visible only to **accepted mutual friends**. A follow, mutual follow, profile visit, message, or pending friend request does not grant presence access.

The current codebase has follow records, but inspection did not find a separate friend-request/acceptance system. Do not reinterpret mutual follows as friendships.

## 2. Current technical risks

1. `presence.js` subscribes to the individual `/presence/{uid}` path passed to `watchPresence`; it does not subscribe to the global `/presence` collection.
2. `database.rules.json` denies root reads and cross-user reads of individual `/presence/{uid}` records. The current listener can therefore read only the signed-in user's own presence.
3. The current rules are fail-closed for cross-user presence. Accepted-friend access is not implemented yet, which is safer than exposing presence to strangers.
4. Call-site audit found inconsistent `watchPresence` usage: `home.html` and `messages.html` pass the signed-in UID and therefore observe only their own presence; `members.html` and `member.html` call `watchPresence` without the required UID, so the function returns a no-op unsubscribe and never supplies online data. These pages must not be described as having working friend/member presence.
5. `messages.html` renders online indicators for conversation peers and followed people while its listener observes only the current user's UID. Those indicators cannot be treated as reliable peer-presence data under the current rules.
6. Existing follows are not proof of an accepted friendship; `messages.html`'s followed-people shortcut must not become a presence authorization source.
7. The current `showOnlineStatus` preference is read by the publishing client. Client-side hiding alone is not a sufficient security boundary.

## 3. Proposed data model

### Firestore: `friendRequests/{requestId}`

Use a deterministic request ID based on sender and recipient UIDs, with validation that prevents self-requests and duplicate active requests.

Fields:
- `senderUid`: authenticated sender UID
- `recipientUid`: intended recipient UID
- `status`: `pending`, `accepted`, `declined`, or `cancelled`
- `createdAt`, `updatedAt`: server timestamps
- `acceptedAt`: server timestamp, present only when accepted

Rules:
- Sender creates a pending request for another user only.
- Recipient alone may accept or decline a pending request.
- Sender alone may cancel a pending request.
- Neither participant may directly create an accepted friendship record.
- Users cannot backdate or forge server timestamps.
- A request cannot be changed after a terminal state except through an explicitly defined trusted administrative process.

### Firestore: `friendships/{pairId}`

The pair ID is deterministic from the two UIDs in sorted order. Fields:
- `memberA`, `memberB`: sorted distinct UIDs
- `status`: `active` (or a terminal state if retained for audit)
- `createdAt`, `acceptedAt`, `updatedAt`: server timestamps

Only trusted backend code creates, changes, or removes friendship records. A participant may read their own friendship record. Non-participants cannot read it. Clients cannot write friendship records or mark themselves as friends.

### Realtime Database: `presenceAccess/{viewerUid}/{targetUid}`

This is a private access index maintained by trusted backend code:
- The viewer may read only their own access list if the client genuinely needs it.
- Clients cannot create, update, or delete access grants.
- A grant is created in both directions only after an accepted friendship is committed.
- Both directions are removed when the friendship ends or a block policy requires revocation.
- The access index must not contain profile details or other unnecessary personal data.

The access index is an authorization aid, not the source of truth. The Firestore friendship record is authoritative.

## 4. Presence read and write policy

For `/presence/{uid}`:
- The owner may read their own presence.
- Another authenticated user may read it only if the server-maintained access index grants that viewer access.
- Only the authenticated owner may write their own presence.
- Unauthenticated reads and writes are denied.

For `/presenceSettings/{uid}`:
- Only the owner may read and write their settings.
- The user's `showOnlineStatus=false` preference must make their status unavailable to everyone except themselves, including accepted friends.
- The implementation must enforce this at the data/rules boundary, not merely by hiding a UI indicator.

For `/presenceAccess`:
- Deny all client writes.
- Limit reads to the viewer's own access list only if needed by the chosen client design; otherwise deny client reads too.
- Trusted backend Admin SDK writes are outside client rules and must be secured by server authorization.

Do not allow a client to read the root `/presence` path. The client must not enumerate all users' online records.

## 5. Client listener design

Replace the global root listener with targeted listeners:
1. Load the signed-in user's accepted friendship list.
2. Subscribe only to each accepted friend's individual `/presence/{friendUid}` path.
3. Display online state only for those friends.
4. Stop listeners when the user signs out, the screen is left, the friendship is removed, access is revoked, or the component is disposed.
5. Handle permission-denied responses by removing that user's online indicator and logging a safe diagnostic; do not fall back to a global listener.
6. Keep the user's own online state separate from friend presence subscriptions.

The listener list must be reconciled when friendships change, not only at initial page load.

## 6. Trusted backend responsibilities

Use Firebase Cloud Functions or another authenticated trusted service with Admin SDK access. Do not place Admin credentials in browser code or repository files.

On acceptance, the backend should:
1. Re-read and validate the pending request and both user records.
2. Confirm the recipient is the authenticated accepting user.
3. Check for self-request, duplicate, block, or other disqualifying relationship state if those features exist.
4. Create the canonical friendship record idempotently.
5. Create both directional presence-access grants idempotently.
6. Record an audit event and reconcile partial failures safely.

On unfriend/removal:
1. Confirm the caller is a participant or authorized moderator.
2. Remove or deactivate the friendship.
3. Revoke both directional presence-access grants.
4. Ensure existing listeners lose access promptly.
5. Record an audit event.

Backend operations must be idempotent and retry-safe. Add a reconciliation process so a partial failure cannot leave access grants that disagree with authoritative friendship records.

## 7. Online-status opt-out

When a user disables online status:
- Their presence must not be readable by friends or other users.
- Their own account may still read its own state if needed.
- The server-side publishing/authorization design must ensure stale presence is removed or made unreadable.
- Re-enabling status should restore visibility only to currently accepted friends.
- A stale access grant must never override the opt-out.

## 8. Blocking and account restrictions

Before implementation, inspect whether GBD already has a block/report restriction model. Do not invent a parallel block feature or silently assume one exists.

If blocking exists, a block by either participant must revoke presence visibility in both directions and prevent new friend requests or acceptance according to the existing block policy. Suspended/deleted accounts must not retain presence access.

## 9. Security and emulator test matrix

Tests must cover at least:

| Scenario | Expected result |
|---|---|
| User reads own presence | Allowed |
| Stranger reads another user's presence | Denied |
| Accepted friend reads presence | Allowed when target has online status enabled |
| Pending request reads presence | Denied |
| Declined/cancelled request reads presence | Denied |
| Mutual follows without accepted friendship | Denied |
| User reads root `/presence` | Denied |
| Unauthenticated user reads presence | Denied |
| User writes another user's presence | Denied |
| User writes their own access grant | Denied |
| User reads another viewer's access list | Denied |
| Friend is removed | Both access directions revoked |
| Target disables online status | Hidden even from accepted friends |
| Target re-enables online status | Visible only to current accepted friends |
| Backend acceptance is retried | One friendship and one pair of grants; no duplicates |
| Partial backend failure | Reconciliation restores consistency without granting unauthorized access |
| Listener is disposed or friendship removed | Listener is unsubscribed and indicator cleared |

Also test RTDB rules with the exact deployed path expressions in the local emulator before changing any review rules. Confirm RTDB rules support the selected cross-path lookup expression and that the lookup cannot be influenced by client writes.

## 10. Staged implementation plan

1. **Design review:** Confirm this specification and inspect existing block/report and relationship data.
2. **Rules tests:** Add emulator tests for friendship and presence access before changing rules.
3. **Backend:** Implement request acceptance, friendship lifecycle, access synchronization, audit, and reconciliation in the review environment.
4. **Rules:** Apply least-privilege Firestore and RTDB rules in review configuration only.
5. **Client:** Replace global presence listener with accepted-friend-specific listeners and cleanup.
6. **Integration:** Test request/accept/unfriend, privacy opt-out, sign-out, reconnect, and permission revocation.
7. **Review:** Inspect all changed files and CI results. Keep production untouched until a separate explicit release approval.

## 11. Explicit non-goals for this stage

- No production Firebase rules or data changes.
- No Firebase deployment.
- No Cloudflare deployment.
- No automatic migration of follows into friendships.
- No public display of all users' online status.
- No client-side authority to create friendships or presence grants.
- No claim that this specification is already implemented or live.


## 12. Additional findings from branch inspection

Further inspection of `firestore.rules.review-v2`, `member-connections.html`, and `members.html` found:

- `users/{uid}` already has a `blockedUsers` array field.
- The user document update rule permits the owner to change one blocked-user entry per update, limits the array to 500 entries, and prevents adding the owner's own UID.
- This confirms that a basic block-list data field and constrained owner update path exist. It does **not** by itself prove that every messaging, profile, friend-request, or presence path consistently enforces blocks.
- The rules helper named `isMutualFriend(uid)` currently checks for two reciprocal `follows` documents. Despite its name, it represents mutual following, not an accepted friendship. Do not use it for presence authorization.
- `member-connections.html` is a Followers/Following screen backed by the `follows` collection; it is not an accepted-friends screen.

### Required block integration

Before implementation, inspect all usages of `blockedUsers` and verify enforcement across friend requests, messaging, profile visibility, and presence. The trusted friendship backend must check both users' block lists before accepting a request or granting presence access. If either side blocks the other, no friendship presence grant may be created. On a new block, revoke any existing presence grants in both directions and stop relevant listeners. Unblocking must not automatically recreate friendship or presence access; a new valid friendship state is required.

### Corrected design-review checkpoint

The codebase has a block-list field, but the full block enforcement lifecycle has not yet been audited. The accepted-friends-only design remains proposed and unimplemented. The next security task is to trace all `blockedUsers` readers/writers and test whether a block can currently be bypassed through presence or messaging.


## 13. Block-enforcement audit findings (review branch)

Inspected `messages.html`, `member.html`, `home.html`, `public-member.html`, `members.html`, `presence.js`, `database.rules.json`, and the relevant portions of `firestore.rules.review-v2`.

### What is implemented

- The owner can add/remove a UID in their own `users/{uid}.blockedUsers` array through the messaging Safety control.
- The Firestore user update rule permits a constrained one-entry change to that array, limits its size, and prevents a user from adding their own UID.
- In `messages.html`, `refreshBlockState()` reads only the current user's own block list and checks whether the current peer is in it.
- The messaging UI disables the text composer, send, voice-recording, and call controls when the current user has blocked the peer. It also offers an Unblock action.

### Security gaps found

1. **The check is one-directional and client-side.** The messaging page checks whether I blocked the other person. The inspected code does not check whether the other person blocked me.
2. **The Firestore conversation/message rules do not enforce blocks.** Conversation membership is the main authorization condition for reading and creating messages. The inspected message create/update paths do not check either participant's `blockedUsers` list. A modified client can bypass disabled UI controls if rules continue to permit the operation.
3. **Calls are not shown to be protected by the block list at the rules boundary.** The inspected messaging code disables call buttons only for the local block state. The relevant call authorization rules and call initiation path still need a separate complete audit.
4. **Presence is not protected by blocks.** Current RTDB presence rules allow any authenticated user to read an individual user's presence record. No block-aware presence authorization is present.
5. **Profile and feed enforcement remains unproven.** The inspected public profile and feed paths did not establish consistent block filtering or server-enforced denial. This requires a full targeted audit before implementation.

### Required security behavior

- A block by either participant must prevent new friend requests/acceptance, message sends, and calls according to a consistent server-enforced policy.
- Existing conversations may remain available for history if that is the chosen product policy, but sending and calling must be denied while a block is active. This product detail should be confirmed before implementation if history access is to change.
- Presence grants must be revoked in both directions immediately when a block is created.
- Unblocking must not automatically recreate friendship or presence access.
- Do not rely on hidden buttons, disabled controls, or client-side block checks as authorization.

### Next audit task

Trace all call creation/acceptance rules and client paths, then inspect feed/profile access behavior for blocked users. After that, write the complete block-policy enforcement matrix and add emulator tests before modifying any review rules or app code.


## 14. Call authorization audit findings

Inspected the call rules in `firestore.rules.review-v2` and call creation, acceptance, rejection, end, and signaling flows in `messages.html`.

### Existing call controls

- A call document must be created by the authenticated caller, with a different callee and exactly those two participants.
- Both caller and callee must already belong to the referenced conversation.
- The initial call status must be `ringing`.
- Only the callee can transition a ringing call to `accepted` or `rejected`.
- Either participant can end a ringing or accepted call.
- Signaling reads and writes are restricted to the two call participants, and the offer/answer document IDs are tied to caller/callee roles.

These are useful baseline checks, but they do not implement block-aware authorization.

### Security gaps

1. **Call creation does not check blocks.** A conversation participant can create a ringing call even if either participant has blocked the other. The UI only checks the caller's local block list.
2. **Call acceptance does not re-check blocks.** The callee can accept a ringing call without a rule-level check of either participant's block list.
3. **Call signaling does not check blocks or terminal call state.** Participant-only access remains possible for signaling documents even after the call has ended or been rejected, subject to the existing parent-call membership check.
4. **Incoming-call push is not proof of authorization.** The push endpoint must independently verify the Firebase ID token, call participant relationship, current block state, and call status before sending a notification. A client-side push request must never bypass Firestore rules.
5. **The call UI is not a security boundary.** Disabling call buttons for the local block state cannot prevent a modified client from writing directly to Firestore if the rules permit it.

### Required call policy

- Reject call creation if either participant has blocked the other.
- Reject acceptance if either participant has blocked the other since the call was created.
- Deny new signaling writes once a call is rejected or ended; consider whether signaling reads should also stop after terminal status while preserving any required diagnostics.
- On block creation, terminate any ringing or active calls between the two users through a trusted backend process. Do not rely on the blocked user's browser remaining open to end the call.
- Push notification service must verify the same policy server-side before delivery.
- A block must not automatically delete conversation history unless the product explicitly chooses that behavior.

### Additional test cases

- Caller has blocked callee: call creation denied.
- Callee has blocked caller: call creation denied.
- A block is added after ringing but before acceptance: acceptance denied and call closed.
- A block is added during an active call: trusted backend ends the call and future signaling writes are denied.
- A participant attempts signaling after rejected/ended status: denied.
- Non-participant reads or writes call/signaling documents: denied.
- Caller cannot answer their own call; callee cannot create the caller's offer.
- Push request for a blocked or terminal call: no notification is sent.

### Next audit task

The next remaining area is profile and feed access for blocked users. Inspect public-profile and post read/comment/write paths and determine whether block enforcement is present at the rules boundary or only in client filtering. Then add the results to this specification before designing rules changes.


## 15. Profile and feed block-enforcement audit findings

Inspected `publicProfiles`, `friendsProfiles`, `posts` and nested comments/reposts, `communityPosts`, plus the profile and feed readers in `public-member.html`, `members.html`, `home.html`, and `community.html`.

### Public and personal profiles

- `publicProfiles/{uid}` can be read by any signed-in user when the document contains only the approved public projection keys and `discoverable == true`. The read rule does not check either user's block list.
- The profile page reads the selected public profile and then queries that person's posts. It does not first verify whether the viewer or profile owner has blocked the other.
- `members.html` queries discoverable public profiles without a block-aware filter. Client-side filtering alone would not be a security boundary.
- `friendsProfiles/{uid}` is currently fail-closed for other users (owner/Admin get only; list denied; client writes denied). This is safer than exposing private Friends-only fields, but there is no trusted projection writer yet.
- The profile page also exposes Follow and Message entry points without an observed two-way block check at the page level. Firestore must enforce any relationship actions regardless of UI visibility.

### Main feed, posts, and comments

- `posts/{postId}` allows reads to any active signed-in user. There is no author/block relationship check.
- `home.html` loads the newest posts globally, supports loading older posts, and can fetch a shared post directly by ID. It does not filter authors against either side's block list.
- Post comments are readable by any active signed-in user. Any active user can create a comment if the basic author/schema checks pass; the rules do not check whether the commenter and post author have blocked one another.
- Existing likes and reposts are also not shown to have block-aware rule checks. Repost reads and creates are allowed for active users under the existing schema, without checking the original post author's block list.
- Post owner edits/deletes and save/like actions are governed by ownership/schema checks but not by block state.

### Community feed

- `communityPosts/{postId}` reads are public for published posts (and Admin). No block check is present.
- `community.html` loads published community posts for signed-out and signed-in visitors. It offers report and owner-delete controls but no block-aware visibility or interaction policy.
- The community post model uses `userId` as its author identifier. Rules and any future backend must use this field consistently when checking block relationships.

### Required policy decisions and enforcement

The current app has one directional block list in `users/{uid}.blockedUsers`. For a consistent policy, define a shared helper that treats a pair as blocked when either user's list contains the other. Then enforce it at the Firestore rules boundary and in trusted server operations.

- Public profile discovery/detail: hide or deny profile access when either side has blocked the other, subject to a product decision about whether public profiles remain visible to signed-out visitors.
- Posts and comments: deny reads and interactions between a blocked pair. Decide separately whether blocking hides the author's posts from the blocker globally or only prevents direct interactions; the safer default is to hide the blocked author's content from the blocker and vice versa.
- Shared post links: a direct document fetch must obey the same block rule as feed queries.
- Community posts: define whether this public, signed-out feed intentionally overrides account blocks. If not, signed-in viewers must receive block-aware access; signed-out public visibility cannot evaluate a signed-in user's block list.
- Follow/message actions: deny new follows or messages if either side has blocked the other, regardless of client controls.
- Block/unblock must not rewrite ownership or erase existing content/history automatically. Unblocking should not restore follows, friendship, or presence access automatically.

### Important Firestore rules limitation to address in design

A collection query must be provably compatible with its security rule constraints. A rule that performs per-document lookups of both users' block arrays may cause query-wide permission failures or excessive rule document access. Before implementation, test the chosen schema with the actual feed/profile query patterns in the Emulator. Consider a trusted backend-maintained pair/block index if direct per-document lookups are too expensive or make queries impractical. Never replace the check with client-only filtering.

### Next step

Write a complete block-policy enforcement matrix covering presence, friendships, calls, direct messages, profiles, follows, posts, comments, reposts, and community posts. Then add positive and negative Emulator tests for each rule path before modifying production or review app behavior.


## 16. Unified block-policy enforcement matrix (design proposal)

**Pair rule:** Treat two accounts as blocked when either account's authoritative block list contains the other UID. A one-sided block is sufficient. The policy applies consistently to browser clients, direct document reads, callable/server endpoints, push delivery, and background jobs. UI filtering is supplementary only.

### Recommended behavior matrix

| GBD feature | When either side has blocked the other | Existing data/history | Enforcement boundary |
|---|---|---|---|
| Online presence | No presence visibility in either direction; revoke both grants | Keep each user's own presence; no stale friend indicator | RTDB rules plus trusted grant revocation; opt-out overrides grants |
| Friend requests | Deny new requests and acceptance; reject pending requests between the pair | Keep request audit/status; do not create friendship | Firestore rules and trusted acceptance handler |
| Friendship | Do not create or retain active friendship while blocked | Unfriend/revoke access; unblocking does not restore friendship | Trusted backend only |
| Direct messages | Deny new message sends in either direction | Keep prior conversation/history readable to its existing participants; block new sends | Firestore rules; server-side message/push paths |
| Calls | Deny creation and acceptance; terminate active/ringing calls when block is added; deny further signaling writes | Keep call metadata for audit; no new call activity | Firestore rules, trusted call termination, push endpoint |
| Public profile | A signed-in blocked pair cannot view each other's profile, even if discoverable | Profile owner retains their own profile; no deletion | Firestore read authorization; query compatibility tested |
| Friends-only profile projection | Never grant access to a blocked pair | Keep private projection owner/Admin-only until trusted projection exists | Firestore rules and trusted projection service |
| Follow/unfollow | Deny new follow creation and follow-state changes that establish a relationship while blocked | Existing follow edges are removed/deactivated when block is applied; unblock does not recreate them | Firestore rules and trusted block handler |
| Main feed posts | Hide/deny posts authored by either member of the blocked pair to the other signed-in member | Do not delete posts; owner retains ownership and own access | Firestore rules and feed query compatibility tests |
| Direct/shared post links | Apply the same block check as normal feed reads; direct ID fetch cannot bypass it | Keep the post for other eligible viewers | Firestore document read rule |
| Comments | Deny reads and new comments between blocked pair; deny comments on the pair's content from the blocked counterpart | Preserve existing comments; do not mass-delete | Firestore rules on parent post and comment path |
| Likes/reactions | Deny adding or changing reactions across the blocked pair | Existing reactions may be retained as historical records; no new interaction | Firestore rules |
| Reposts | Deny reading/creating a repost across the blocked pair; check both reposter and original author | Do not delete original content or unrelated reposts | Firestore rules and original-author relationship check |
| Community posts | Signed-in blocked viewers cannot read or interact with the blocked author's posts | Do not delete published content globally | Firestore rules for authenticated reads/interactions |
| Signed-out Community visitors | Public published posts remain publicly readable while signed out; no account pair exists to evaluate | Public publication remains unchanged | Explicit limitation: anonymous access cannot apply a personal block relationship |
| Reports | A user may still report content/account even when blocked; reporting must not expose private data | Keep reports private to reporter/Admin policy | Trusted report workflow and Admin-only reads |
| Search/discovery | Exclude blocked accounts/content for signed-in viewer | Do not delete account or public record globally | Search endpoint must filter using authoritative block index |
| Notifications/push | Do not send new relationship, message, call, or presence notifications across blocked pair | Keep historical notifications; suppress new delivery | Trusted notification sender validates current block state |

### Lifecycle rules

1. **Block creation:** validate the target UID, persist the block, then trigger an idempotent trusted handler. The handler revokes presence grants both ways, ends calls, closes pending friend requests, removes/deactivates follow edges, and prevents new messages/interactions. The block record is authoritative immediately; cleanup retries must never temporarily grant access.
2. **Unblock:** remove only the block relationship. Do not restore follows, friendships, presence grants, pending requests, or subscriptions automatically. Users must initiate new relationship actions.
3. **Account suspension/deletion:** deny new activity and presence access; revoke relationship grants and notification delivery. Preserve only records required for moderation, legal, or audit purposes.
4. **Race conditions:** every trusted operation re-checks the current pair-block state immediately before committing. A stale client snapshot or stale access index must not override a newly written block.
5. **Auditability:** record actor, target, event type, server timestamp, and operation result in a private audit trail. Never expose private block lists to other users.

### Query and data-model requirement

The current `users/{uid}.blockedUsers` array is the existing owner-managed source. Do not add a second client-writable source of truth. For efficient authorization, evaluate a trusted backend-maintained canonical pair index (for example, a deterministic pair document) that is created when either side blocks and removed only when neither side blocks. The index must be written only by trusted backend code, be fail-closed during partial failures, and be reconciled against both users' block lists.

Before adopting that index, test Firestore rules access-call limits and the actual query shapes for home feed pagination, profile posts, member discovery, shared-post direct fetches, comments, reposts, and Community. If a query cannot prove the block condition for every returned document, redesign the query or use a trusted server query; do not weaken the rule or rely on client filtering.

### Decisions held for owner confirmation

This matrix is a recommended safe baseline, not an implemented policy. The following choices need explicit confirmation before code/rules change:
- Whether prior message history remains readable after a block (recommended: yes, but no new sends).
- Whether signed-out visitors may continue seeing public Community posts (recommended: yes; signed-in blocked viewers are filtered).
- Whether posts are hidden globally between the pair or only direct interactions are denied (recommended: hide each other's posts from the blocked pair).

### Required test coverage before implementation

For each feature above, add both directions of the block test (A blocks B and B blocks A), plus the unblocked positive case. Include direct document reads, collection queries, paginated queries, shared-post ID reads, and server/push endpoints. Add race/retry tests for block creation, unblocking, active-call termination, grant revocation, and index reconciliation. Run all tests in the review Emulator/CI only. Do not change live Firebase rules, live data, Hosting, Workers, or production code as part of this stage.

### Checkpoint

The audit and unified policy proposal are documented. No rules, client code, backend, or live services have been changed. Next task: add isolated Emulator tests for the pair-block index and each authorization path, then use the test results to choose a query-compatible rules/backend design.


## 17. Block-list test foundation checkpoint

Added four Firestore Emulator tests to `tests/firestore-rules.test.js`:
- An owner can add one other UID to their own `blockedUsers` list.
- Another user cannot read that private list.
- Another user cannot modify the owner's list.
- A user cannot add their own UID to their block list.

Commit: `7947b20c5a60e1223b981239d72080461660d6c4`.

These are storage/ownership tests only. They do not yet prove that a block prevents messages, calls, profile reads, feed reads, follows, comments, reposts, or presence access. The new commit did not return a GitHub Actions workflow run, so these four tests are **not yet reported as executed or passed**.

Next: define and test the trusted pair-block index and add expected-denial tests for each protected resource before changing review rules. Keep production and live Firebase services untouched.


## 18. Pair-block index client-boundary tests and first test correction

Added three Emulator tests for the proposed trusted `blockPairs/{pairId}` index:
- Client cannot create a pair-block index record.
- Client cannot read a pair-block index record.
- Client cannot modify a pair-block index record.

The test records are seeded only through `withSecurityRulesDisabled`, which simulates trusted test setup; it does not implement or prove a production backend writer. The Admin SDK/backend lifecycle still needs separate tests.

The first CI run for the block-list ownership tests exposed a fixture problem: the seeded `users/private-user` document lacked the immutable `createdAt` field required by the existing user update rule. The test fixture was corrected to include `createdAt`, `updatedAt`, and an empty `blockedUsers` list. The failing run had 18 passing tests and one failed test; do not count that run as a pass.

Commits:
- Pair-index client-denial tests: `ed601fb88a84339a7fa35dde42999d8fe4eab7b6`
- User fixture correction: `bd12f0aedf815135c6322150318af23022f2074d`

Next checkpoint: wait for the latest review-branch CI run and inspect the Firestore test result. Only after the baseline passes should tests be expanded to message/call/profile/feed resource denial. No Firestore rules or application authorization logic have been changed in this stage.


## 19. Owner-confirmed block policy decisions (supersedes earlier pending-decision notes)

The owner has explicitly approved the following product behavior for GBD:

1. **Existing messages:** Both existing participants retain read access to their prior conversation/message history after a block. Neither participant may send new messages to the other.
2. **Calls:** Neither participant may create or accept calls with the other while the block is active. Active/ringing calls must be ended by a trusted backend handler; new signaling activity is denied.
3. **Posts and content:** Posts, comments, and reposts are hidden from each other across a blocked pair. New likes, reactions, comments, reposts, and other interactions between the pair are denied. Existing content is not globally deleted.
4. **Community anonymous access:** Published Community posts remain visible to logged-out visitors. Signed-in viewers in a blocked pair cannot read or interact with the blocked author's Community content. Anonymous visitors cannot be matched to a personal block list; this limitation is intentional and accepted.
5. **Block direction:** A block by either user applies in both directions for the protected interactions and visibility listed above.

These decisions supersede earlier statements in this document that these four product choices were still awaiting confirmation. They are policy approvals only. They do not authorize production changes, Firebase deployment, or live data modification.

## 20. Remaining architecture decision

The remaining design choice is the trusted backend implementation for the canonical pair-block index and lifecycle handling. Proposed default: Firebase Cloud Functions using the Admin SDK in the non-production gbd-rebuild project, with idempotent handlers, audit records, retries, and reconciliation. No Admin credentials may be placed in browser code or committed to the repository. Confirm the deployment region, required services, and backend permissions before implementation.

## 21. Corrected presence audit and staged emulator test plan

**This section supersedes the stale presence statements in Sections 2, 12, and 13 wherever they describe the current listener or current RTDB read policy.** The current checked-in files on this branch are `presence.js` and `database.rules.json`.

### Verified current behavior

- `presence.js` subscribes only to `presence/{signedInUid}` for the user's own online indicator. It does not subscribe to the `presence` root and does not currently subscribe to other members' presence.
- `database.rules.json` denies root reads and writes.
- `presence/{uid}` reads and writes are permitted only when `auth.uid === uid`.
- `presenceSettings/{uid}` reads and writes are permitted only to that UID.
- `presenceAccess` denies all client reads and writes.
- Therefore, a stranger and an accepted friend are both currently denied access to another member's presence. This is intentionally fail-closed; accepted-friend sharing is not implemented.
- The client reads `showOnlineStatus` to decide whether to publish its own presence. Current cross-user rules do not yet use that setting because cross-user reads are denied altogether.
- The existing RTDB tests cover owner access, stranger/anonymous denial, root enumeration denial, private settings, client grant-write denial, and denial of a legacy friend grant under the current owner-only policy.

### Phase A — preserve and verify the current fail-closed baseline

Keep these as passing baseline expectations before any rule change:

1. Owner can read and write only their own `presence/{uid}`.
2. Stranger and unauthenticated user cannot read another user's presence.
3. An accepted-friend-like seeded grant does not bypass the current owner-only rule.
4. Root `presence` reads are denied.
5. Clients cannot read or write `presenceAccess` grants.
6. Only the owner can read or write their `presenceSettings`.
7. Another user cannot write the owner's presence or settings.

### Phase B — desired accepted-friend authorization tests (add with the future implementation)

These are **future requirements**, not claims about current behavior. Add tests when the trusted friendship and grant model is implemented:

1. Accepted friend can read target presence when the target's `showOnlineStatus` is true or unset (per the agreed default).
2. Stranger, mutual follower without an accepted friendship, pending requester, declined requester, and cancelled requester are denied.
3. Accepted friend is denied immediately when target sets `showOnlineStatus=false`, even if a stale grant exists.
4. After opt-in is restored, only currently accepted, unblocked friends can read presence.
5. A grant in `presenceAccess/{viewerUid}/{targetUid}` cannot be forged, edited, or deleted by a client.
6. Viewer cannot read another viewer's access list; if the client does not need the access list, keep all client reads denied.
7. A block by either side denies both directions and revokes both grants. A stale grant must not override the authoritative block state.
8. Unfriend revokes both grants; unblocking does not recreate friendship or grants.
9. Backend acceptance/retry creates one canonical friendship and exactly two directional grants; duplicate and partial-failure retries are safe.
10. Suspended/deleted accounts cannot retain or regain presence access.
11. A user cannot read the root `presence` path even after friend-level access is introduced.

### Rules-engine and lifecycle validation

- Test the exact cross-path RTDB rule expression in the Realtime Database Emulator before adopting it. Verify that the rule can safely check both the viewer's grant and target's online-status preference, and fails closed if either lookup is missing or malformed.
- Do not assume RTDB rules can query Firestore friendship documents. If the chosen RTDB rule relies on a derived grant, the grant must be written only by trusted backend code and reconciled against authoritative Firestore friendship and block state.
- Verify grant revocation and opt-out behavior using emulator reads after each state transition, not just by checking database contents.
- Add backend tests for accept, retry, unfriend, block, unblock, suspension, deletion, and reconciliation. Use Admin SDK test setup only for fixtures; separately test the trusted handler that performs the writes.
- Add client tests that verify the listener subscribes only to the signed-in user's own presence today, and later only to accepted friends' individual paths; verify unsubscribe and indicator clearing on sign-out, friendship removal, permission denial, and component disposal.
- Never fall back to a global presence listener after a permission error.

### Implementation gate

Do not change RTDB rules or client presence behavior until Phase A passes and the Phase B test design is implemented against the intended authorization model. All work remains confined to the review branch and local emulators. Production rules, production data, Hosting, Workers, and deployments remain out of scope without separate explicit release approval.
