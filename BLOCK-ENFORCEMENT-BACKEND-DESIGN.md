# Block Enforcement Backend Design

**Status:** Owner-approved for review-branch implementation only  
**Branch:** `review/firestore-rules-hardening-v2`  
**Firebase target:** `gbd-rebuild` (non-production review project)  
**Backend:** Firebase Cloud Functions with Firebase Admin SDK  
**Proposed region:** `us-central1` (provisional; verify supported deployment configuration before any deployment)  
**Deployment status:** Not deployed. Billing has not been activated by this work.

## 1. Approved product policy

For users A and B, the pair is blocked if either user's authoritative `users/{uid}.blockedUsers` list contains the other UID.

- A block applies in both directions.
- Existing conversations and message history remain readable to both existing participants.
- New messages, new calls, call acceptance, and new call signaling are denied in both directions.
- Active/ringing calls must be ended by trusted backend handling.
- Posts, comments, and reposts are hidden between the blocked pair; new reactions and other interactions are denied.
- Published Community posts remain visible to signed-out visitors. Signed-in members of a blocked pair cannot read or interact with each other's Community content.
- Unblocking does not restore friendships, follows, calls, or other relationships automatically.
- Safety reports remain available, including reports involving a blocked account.

## 2. Security authority and data model

### Existing source of truth

The existing owner-managed `users/{uid}.blockedUsers` array remains the authoritative user block list for this stage. Client rules already constrain an owner to one block-list entry change per update, cap the list, and prevent self-blocking.

### Trusted pair index

Use `blockPairs/{pairId}`, where `pairId` is the two distinct UIDs sorted lexicographically and joined with a stable delimiter. The index is private and client-inaccessible.

Suggested fields:
- `memberA`, `memberB`: sorted UIDs
- `blocked`: boolean, true if either user's source list contains the other
- `blockedBy`: list containing only the blocking member UID(s)
- `createdAt`, `updatedAt`: server timestamps
- `schemaVersion`: integer

Do not store names, emails, phone numbers, message content, or other profile data in the index.

The index is a derived enforcement/side-effect aid, not a replacement for the source block lists. It must be recomputed from both users' current records, not trusted from client payloads.

## 3. Cloud Functions responsibilities

Implement functions in a dedicated server-only `functions/` package using supported Firebase Functions and Admin SDK dependencies.

### Block-list synchronization

A Firestore user-document update handler observes changes to `blockedUsers`:
1. Determine the changed UID and all affected pair IDs from before/after arrays.
2. Re-read both users' current documents using Admin SDK.
3. Recompute whether either direction is blocked.
4. Upsert the canonical pair index idempotently; preserve a minimal audit timestamp and blocking UID list.
5. If blocked, revoke both directions of `presenceAccess`, terminate active/ringing calls between the pair, and close or invalidate pending friend requests according to the approved policy.
6. If unblocked, mark the pair unblocked but do not recreate friendships, presence grants, or requests.
7. Record a minimal audit event without sensitive content.

Handlers must tolerate duplicate delivery, retries, out-of-order events, missing/deleted user records, and partial failures. A stale event must never overwrite a newer recomputed state.

### Reconciliation

Provide a scheduled or callable Admin-only reconciliation operation that:
- Recomputes index state from the current source user documents.
- Repairs missing or stale pair-index records.
- Revokes stale presence grants and disallowed relationship artifacts for blocked pairs.
- Does not create friendships or grants during unblock.
- Emits aggregate counts and safe diagnostics, not personal message contents.

A reconciliation tool must be protected by Firebase callable authentication plus an explicit Admin authorization check. It must not be publicly callable.

### Call termination

When a pair becomes blocked, trusted backend code finds calls involving both UIDs in ringing or active states and transitions them to an ended/blocked terminal state with server timestamps. Client call acceptance and signaling must independently be denied by rules after a block; backend termination is cleanup, not the sole security boundary.

## 4. Immediate enforcement versus asynchronous side effects

Firestore triggers are asynchronous. Therefore the pair index alone must not be treated as an immediate block authorization boundary while the client can still update the source block list.

For direct Firestore document operations, review rules must check both participants' current source block lists where practical, and tests must prove the intended behavior. The pair index supports trusted cleanup, presence revocation, auditing, and backend workflows.

Firestore rules are not query filters. A broad feed/profile/community query cannot be made safe merely by adding a per-document block condition. Query compatibility must be tested separately. Where rules cannot prove a query excludes blocked authors, the query must fail closed and the application must use a safe server-backed or otherwise provably constrained read model. Do not weaken rules to keep a broad client query working.

## 5. Presence integration

- The trusted backend revokes `presenceAccess/{viewerUid}/{targetUid}` in both directions when either user blocks the other.
- Presence reads must be denied for blocked pairs even if a stale grant remains.
- A user's `showOnlineStatus=false` preference overrides any friendship or stale access grant.
- Client writes to `presenceAccess` remain denied.
- Do not convert mutual follows into accepted friendships.
- Listener cleanup and friend-specific presence subscriptions remain part of the separate friendship/presence implementation stage.

## 6. Required emulator and integration tests

### Pair index and backend behavior
- A blocks B; index becomes blocked with A as blocker.
- B blocks A; index remains blocked with both blockers.
- A unblocks B while B still blocks A; index remains blocked.
- Both unblock; index becomes unblocked and no relationship/grant is recreated.
- Duplicate trigger delivery is idempotent.
- Out-of-order trigger delivery recomputes current source state and cannot restore stale access.
- Missing user, deleted user, and partial failure are handled fail-closed.
- Reconciliation repairs stale/missing index records.

### Authorization
- Both block directions deny profile/post/comment/repost reads and new interactions where the policy requires.
- Both block directions deny new messages, calls, call acceptance, and signaling.
- Existing participants retain prior message-history access.
- Unrelated users retain normal access.
- Signed-out users retain published Community read access.
- Signed-in blocked users cannot read each other's Community posts.
- Safety-report creation remains available.
- Presence remains denied after block even if a stale grant is seeded.

### Query behavior
Test direct gets separately from collection queries, pagination, feed, search, and Community queries. A rule rejection of a query is an acceptable secure outcome until a safe read model is implemented.

## 7. Review-only implementation sequence

1. Add backend package and emulator-compatible function source; do not add credentials.
2. Add deterministic unit tests for pair IDs, recomputation, event retries, and stale-event handling.
3. Add Firestore/RTDB emulator tests for rules and presence behavior.
4. Implement trigger and reconciliation logic with idempotent writes.
5. Harden review rules and client read paths only after query behavior is understood.
6. Run CI and inspect all changed files.
7. Report any unsupported query pattern or incomplete feature explicitly.
8. Keep all deployment workflows manual and gated. No deployment, billing activation, live Firebase configuration change, production edit, or release is authorized by this approval.

## 8. Explicit exclusions

- No production Firebase project changes.
- No Firebase deployment or billing activation.
- No Cloudflare deployment.
- No Admin private keys, service-account JSON, or secrets in source control.
- No client writes to `blockPairs` or `presenceAccess`.
- No claim that code in this design document is already implemented or live.
