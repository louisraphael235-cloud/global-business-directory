# GBD Private Follow Relationships — Design

Status: approved product choice; design only. This document does not change production Firebase or deploy anything.

## Decision

Use private follow relationships. A signed-in member must not be able to enumerate another member's followers or following list. The app may show public aggregate counts, but those counts must be written by trusted server code rather than trusted from a browser.

## Proposed Firestore layout

For a user follow from follower A to target B, write two reciprocal documents in one atomic batch:

- `users/{A}/following/user_{B}`
- `users/{B}/followers/{A}`

For a business follow from member A to business C:

- `users/{A}/following/business_{C}`
- `businesses/{C}/followers/{A}`

Each record contains only:
- `followerId`
- `targetId`
- `targetType` (`user` or `business`)
- `createdAt`

No email, private profile fields, message content, or other sensitive data belongs in these records.

## Read permissions

- A member may read their own `users/{uid}/following` and `users/{uid}/followers` subcollections.
- A member may read their own follow edge to determine whether they follow a target.
- A business owner may read the business's follower records.
- Other members cannot list another person's follow records.
- The legacy top-level `follows` collection will be denied for client reads and writes after the client migration is complete.

## Public counts

Public profile pages may display follower/following totals, and public business pages may display follower totals. These totals must be maintained by trusted server code (for example, a Cloud Function triggered by creation/deletion of the private relationship documents). Clients must not be allowed to increment or overwrite counts directly.

If trusted server code is not yet deployed, the UI must show a neutral placeholder rather than querying private relationship records or inventing counts.

## App areas that must be migrated

- `public-member.html`: follow/unfollow writes both private edge documents; profile totals read only approved aggregate fields.
- `member-connections.html`: show a private list only when the signed-in viewer owns that list; otherwise show a privacy notice and no relationship names.
- `business.html`: business follow/unfollow uses the private member/business edge paths; only the business owner can inspect its private follower list.
- `communication.js`: followed-member shortcuts read the current member's private `following` subcollection.
- `notifications.html`: new-follower activity must come from a trusted notification event or a narrowly authorized private follower record listener; it must not query a public global follows collection.
- `members.html` and public profile sync: preserve the existing public-profile discoverability policy independently of follow privacy.

## Migration and safety sequence

1. Implement and test private relationship rules and a server-maintained aggregate/notification design on the isolated project.
2. Migrate every listed client read/write path and verify member and business follow/unfollow flows.
3. Add emulator tests proving a stranger cannot list another member's followers or following, while the owner can read their own lists.
4. Only after successful tests, plan a one-time migration of existing top-level `follows` records into reciprocal private documents. Do not delete legacy records until counts and edge parity are verified.
5. Deny all client access to the legacy `follows` collection.
6. Keep production unchanged unless separately authorized.

## Important limitations

- Firestore security rules are not query filters. A query against a global collection cannot safely be made private by relying on the returned documents.
- Client-side counters are not trustworthy because users can tamper with them and concurrent updates can lose increments.
- No runtime or emulator test is claimed by this design document.
- No Firebase rules or hosting deployment is authorized by this document.
