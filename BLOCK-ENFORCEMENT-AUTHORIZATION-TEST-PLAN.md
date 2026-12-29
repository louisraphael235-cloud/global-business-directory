# Block Enforcement Authorization Test Plan

Branch: `review/firestore-rules-hardening-v2`

Status: test design only. No Firestore rules, application code, backend behavior, Firebase data, or production is changed by this document.

## Security invariant
For distinct users A and B, the pair is blocked if either user's authoritative private block list contains the other. Tests must cover both directions independently. A one-way client UI check is not an authorization boundary.

The current source of user blocks is `users/{uid}.blockedUsers`. The proposed `blockPairs/{canonicalPairId}` index is client-inaccessible and intended for trusted-backend writes only. Do not assume it is populated until a trusted writer, retry/reconciliation, and fail-closed lookup contract exist.

## Rule gaps confirmed by source inspection
- `publicProfiles/{uid}`: discoverable safe projections are readable by any signed-in user; no pair-block check.
- `posts/{postId}`: active signed-in users can read posts without author/block checks.
- `posts/{postId}/comments/{commentId}`: reads and creates do not check the post author or block pair.
- `posts/{postId}/reposts/{uid}`: reads and creates do not check the original author.
- `conversations/{id}` and nested `messages/{id}`: participant membership is the main access condition; no two-way block check.
- `calls/{id}` and nested `signaling/{id}`: call participant membership is the main access condition; no two-way block check.
- `communityPosts/{id}`: published documents are readable even to signed-out visitors; no signed-in pair-block filtering.

## Required Firestore Emulator matrix
Seed fixtures with rules disabled. For each pair-sensitive feature test: A blocks B; B blocks A; neither blocks; unrelated C; block added after an existing relationship/document; and unblock behavior. Test direct gets separately from queries and pagination.

### Profiles
- Unrelated C can read a discoverable sanitized profile.
- Either direction of a block denies the blocked pair's profile read.
- Owner/Admin behavior remains explicit.
- Legacy/private profile docs remain denied to unrelated users.

### Posts, comments, reposts
- Either block direction denies reading the author's post and nested comments.
- Either block direction denies creating a comment on the author's post.
- Either block direction denies creating a repost of the author's post.
- Unrelated C retains ordinary allowed access.
- Test direct gets, collection queries, and pagination separately. Firestore rules are not query filters.

### Messages and conversations
- Test conversation get/list, nested message read, regular message create, and missed-call event create.
- If either participant blocks the other, deny new messages in both directions.
- Decide whether prior message history remains readable after blocking. Recommended baseline: preserve existing history for existing participants, but deny new messages and signaling. Do not implement until product policy is confirmed.

### Calls and signaling
- Deny call creation if either participant blocks the other.
- Deny acceptance and signaling if a block exists, including for calls created before the block.
- Test both caller-blocks-callee and callee-blocks-caller, in ringing and accepted states.
- Termination of active calls on block requires trusted backend handling; do not assume rules perform this action.

### Community posts
- Decide whether signed-out visitors retain access to published posts.
- For signed-in users, test both block directions for reads and interactions.
- If signed-out visitors retain public access, document that private block lists cannot be applied to anonymous visitors.

## Query and architecture constraints
- Firestore rules cannot filter query results. Queries that may include blocked authors must be provably constrained or served through a trusted backend/read model.
- Test rules document-access call limits before adding repeated per-result block-list lookups to feed/search queries.
- Prefer a trusted backend-maintained pair index or sanitized read projections with idempotent writes, retries, reconciliation, and fail-closed behavior.
- Preserve safety-report creation even when the reporter and reported user are blocked, subject to existing validation.

## Decisions required before implementation
1. Prior message history after blocking (recommended: existing participants retain history).
2. Signed-out access to published Community posts (recommended: retain, with acknowledged limitation).
3. Hide posts/comments/reposts entirely from blocked pairs or only deny interactions (recommended: hide and deny new interactions).
4. Trusted backend technology and authoritative block-pair index lifecycle.

After these choices, add denial tests, implement the smallest review-branch rules/backend change, and run Emulator tests plus static checks. No production deployment or modification without separate explicit release approval.
