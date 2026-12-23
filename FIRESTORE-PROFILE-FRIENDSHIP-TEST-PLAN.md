# GBD Firestore profile privacy and friendship test plan

Target branch: `feat/normal-profile-about-work-education-privacy`

This is a test specification only. It does not configure Firebase deployment and does not change either Firebase project.

## Required document shapes

### Private owner document: `users/{uid}`

Add two optional maps, writable only by the owner:
- `profileDetails`: exactly `about`, `work`, `professionalBusiness`, `university`, `secondarySchool`, `primarySchool`; each value is a string no longer than 1,000 characters.
- `profileVisibility`: exactly those same six keys; each value is one of `public`, `friends`, `onlyMe`.

Missing detail values are treated as empty. Missing visibility values are treated as `onlyMe`. Existing UID, email, role, createdAt, preferences, blockedUsers, and updatedAt protections remain in force.

### Public projection: `publicProfiles/{uid}`

Keep the existing identity fields. Add only detail fields whose visibility is `public`. Never include email, registration phone, profileVisibility, or details whose visibility is `friends` or `onlyMe`.

### Friends-only projection: `friendProfiles/{uid}`

Contains only detail fields whose visibility is `friends`. It contains no email, registration phone, visibility map, or public-only/only-me details. Reads are allowed only to the owner/admin or a user with an accepted canonical friendship.

### Friend request: `friendRequests/{fromUid}_{toUid}`

Pending document has exactly `fromUid`, `toUid`, `status: pending`, and `createdAt`. Only the sender creates it. The sender and recipient must be distinct active users. Recipient alone may transition it to `accepted` or `rejected`, adding `respondedAt: request.time` and `respondedBy: toUid`. Sender may delete their own pending request to cancel it.

### Friendship: `friendships/{lowerUid}_{higherUid}`

The ID uses lexicographically sorted distinct UIDs. The document has exactly `members` (the two sorted UIDs), `createdAt`, and `createdBy`. Creation must be atomic with the matching request's pending-to-accepted transition. No client updates are allowed. Either member may delete the friendship.

## Security and regression test matrix

| Area | Test | Expected |
|---|---|---|
| Private profile | Owner reads own `users/{uid}` | Allow |
| Private profile | Another active member reads it | Deny |
| Private profile | Owner writes valid six-key detail and visibility maps | Allow |
| Private profile | Unknown detail/visibility key, non-string value, value >1,000 chars, or invalid visibility | Deny |
| Public projection | Public field is written to `publicProfiles` and matches post-batch private source | Allow |
| Public projection | Friends/onlyMe field appears in public projection | Deny |
| Public projection | Email, phone, or visibility map appears in projection | Deny |
| Friends projection | Friends field matches post-batch private source | Allow |
| Friends projection | Non-friend reads it | Deny |
| Friends projection | Follower without accepted friendship reads it | Deny |
| Friends projection | Accepted friend reads it | Allow |
| Friend requests | Sender creates a request to another active member | Allow |
| Friend requests | Self-request, spoofed sender, duplicate request, or inactive target | Deny |
| Friend requests | Recipient accepts/rejects and writes correct response fields | Allow |
| Friend requests | Sender or third party accepts/rejects | Deny |
| Friend requests | Sender cancels own pending request | Allow |
| Friend requests | Recipient/third party deletes pending request | Deny |
| Friendship | Matching request acceptance and canonical friendship are committed atomically | Allow |
| Friendship | Friendship created without matching accepted request | Deny |
| Friendship | Request accepted without matching friendship creation | Deny |
| Friendship | Wrong ID order, extra member, third member, or client update | Deny |
| Privacy transitions | public→friends, friends→onlyMe, public→onlyMe, friends→public | Old projection removed; only selected tier remains |
| Privacy transitions | Stale projection or projection value not equal to private post-batch source | Deny |
| Existing rules | Business owner/admin access and status transitions | Unchanged behavior |
| Existing rules | Feed post, comments, reposts, likes, saves, follows | Unchanged behavior |
| Existing rules | Conversation membership, message create/edit/delete/hide/save, receipts | Unchanged behavior |
| Existing rules | Unread-count clear, increment, and own 0→1 transition | Unchanged behavior |
| Existing rules | Missed, declined, and completed call event message variants | Unchanged behavior |
| Existing rules | Call creation/accept/reject/end, voice→video upgrade, signaling | Unchanged behavior |
| Existing rules | Account controls and default-deny catch-all | Unchanged behavior |

## Test gate

Do not claim this ruleset passes until:
1. The complete rules file compiles with the Firebase Emulator.
2. Every test above is executed against the emulator with authenticated test identities.
3. The existing business, feed, messaging, call, and signaling regression tests pass.
4. The exact same candidate rules are then deployed to the separate `gbd-test-environment` project and smoke-tested.
5. Production remains untouched until the user explicitly approves a separate production release.

## Important implementation constraint

Firestore rules do not automatically sanitize or project fields. The client must write the private source and both projection documents in a single batch/transaction, and rules must validate projection values against `getAfter(users/{uid})`. A privacy downgrade must remove the field from the old projection in that same atomic write. If any part is missing, reject the batch rather than leaving stale shared data.
