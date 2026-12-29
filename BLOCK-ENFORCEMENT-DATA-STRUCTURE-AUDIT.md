# Block Enforcement Data-Structure Audit

**Status:** Review-branch audit completed; no enforcement code changed by this audit  
**Branch:** `review/firestore-rules-hardening-v2`  
**Firebase target:** `gbd-rebuild` (review only)  
**Production:** Untouched

## 1. Authoritative block list

- Source of truth is `users/{uid}.blockedUsers` (Firestore).
- Owner updates are constrained in `firestore.rules.review-v2`: the field is a list capped at 500 entries; each update changes exactly one membership; self-block additions are rejected.
- `messages.html` currently reads only the signed-in user's own `blockedUsers` list to set `activePeerBlocked`.
- The client currently fails open if that read errors: the catch handler sets `activePeerBlocked=false`. This is a UI weakness, not an authorization boundary.
- The client toggles block state with `arrayUnion(peer)` / `arrayRemove(peer)` on the current user's user document.

## 2. Conversations and messages

- Conversation documents are `conversations/{conversationId}`; they contain a two-member `participants` array.
- Existing conversation reads are participant-scoped.
- Conversation creation is a two-participant customer/owner or member conversation.
- Conversation updates currently permit participants to change last-message metadata and personal conversation preferences. The current rules do not check either participant's block list.
- Messages are nested at `conversations/{conversationId}/messages/{messageId}`.
- Existing message reads are conversation-member scoped. The rules do not currently distinguish historical reads from new writes based on a block.
- The approved policy is to preserve existing conversation/message history while denying new messages in either direction after either user blocks the other.
- A further code/rules pass must inspect the complete message validation functions and all client message writers before narrowing write permissions. Do not change conversation reads to deny history.

## 3. Calls and signaling

- Call documents are `calls/{callId}`.
- Observed fields include `conversationId`, `callerId`, `calleeId`, `participants`, `callType`, `status`, and `createdAt`; statuses include ringing, accepted, rejected and ended.
- Signaling is nested at `calls/{callId}/signaling/{signalId}`; observed signaling fields include `senderId`, `recipientId`, `kind`, `payload`, and `createdAt`.
- Call creation, acceptance and signaling rules currently check membership and state but do not check either participant's block list.
- The approved policy requires blocking new calls, acceptance and signaling in both directions, and trusted cleanup of active/ringing calls.
- The backend must only end calls whose participant pair matches the affected pair and whose status is still ringing/accepted. Use a transaction or guarded update to avoid overwriting a terminal status.

## 4. Realtime Database presence

- `database.rules.json` denies root reads and writes.
- `presence/{uid}` currently allows any authenticated user to read and only that UID to write.
- `presenceSettings/{uid}` is owner-readable and owner-writable.
- No `presenceAccess` path currently exists in the rules.
- `presence.js` currently subscribes to the entire `presence` root. Under the current root rules, that listener is denied; the implementation does not yet use friend-scoped listeners.
- Therefore, pair-index synchronization alone cannot implement presence revocation. Presence access requires a separate approved friendship/presence redesign, server-managed access index, and corresponding RTDB rules/tests. Do not add broad authenticated reads to make the current listener work.

## 5. Pair-index and trigger design implications

- `blockPairs/{pairId}` is not present in the inspected Firestore rules. Add an explicit deny-all client rule for the collection before any backend writer is introduced.
- A user-document update trigger can observe changed `blockedUsers`, but must derive the affected peers from both before/after arrays and re-read both current user documents before writing the canonical pair state.
- Trigger events are at-least-once and can be delayed. Re-read current source documents; never write a state inferred only from an old event payload.
- A trigger that only sees one changed user's document cannot safely discover every pair affected by the other user's concurrent update without re-reading and reconciling the affected peers. A scheduled/admin-only reconciliation path remains required.
- Do not store message content or profile data in the pair index.

## 6. Query and rules constraints

- Firestore rules are not query filters. A global feed or broad Community query cannot be made safe by a per-document block check unless the query itself proves the required condition.
- Direct document access, collection queries and pagination must be tested separately.
- For reads that cannot be proven safe under rules, fail closed and move to a safe server-backed/projection design; do not weaken the rules to preserve an unsafe broad query.
- Signed-out visitors must continue to read published Community posts. Signed-in blocked users must not read each other's Community content; this mixed access policy needs explicit rule/query design and emulator tests.

## 7. Immediate next implementation order

1. Add a dedicated server-only `functions/` package with pinned compatible Firebase Functions/Admin SDK dependencies and no credentials.
2. Implement pure affected-pair derivation and current-state recomputation tests.
3. Implement an idempotent Firestore user-update trigger and guarded pair-index writes.
4. Add `blockPairs` client-deny rules and emulator tests.
5. Inspect and harden message, call, and signaling authorization without removing historical message reads.
6. Design presence/friendship access as a separate stage; do not pretend the current RTDB rules support it.
7. Implement query-compatible feed/profile/Community read models only after testing actual query patterns.
8. Run CI, inspect the full diff, and report any incomplete enforcement explicitly.

## 8. Explicit non-actions

This audit did not change Firestore rules, Realtime Database rules, application pages, Firebase data, Cloud Functions, billing, Hosting, Workers, or production. No deployment was run.
