# Friendship and Online Presence Access Specification

**Status:** Design proposal only — not implemented  
**Target branch:** `review/firestore-rules-hardening-v2`  
**Environment:** GBD review work only. No production changes, Firebase deployments, or live data changes are authorized by this document.

## 1. Confirmed product decision

Online status is visible only to **accepted mutual friends**. A follow, mutual follow, profile visit, message, or pending friend request does not grant presence access.

The current codebase has follow records, but inspection did not find a separate friend-request/acceptance system. Do not reinterpret mutual follows as friendships.

## 2. Current technical risks

1. `presence.js` currently subscribes to the entire `/presence` collection.
2. `database.rules.json` denies root reads but permits authenticated reads of individual `/presence/{uid}` records. Therefore the root listener is incompatible with the current rules and should fail.
3. Any authenticated user can currently read another individual user's presence record, which is broader than the confirmed accepted-friends-only policy.
4. Existing follows are not proof of an accepted friendship.
5. The current `showOnlineStatus` preference is read by the publishing client. Client-side hiding alone is not a sufficient security boundary.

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
