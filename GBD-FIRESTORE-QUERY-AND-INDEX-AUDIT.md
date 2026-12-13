# GBD Firestore Query and Index Audit

**Branch:** `gbd-global-social-rebuild-dec13`  
**Audit type:** Read-only source inspection  
**Date:** 2026-12-13  
**Status:** Findings documented; no index definitions or application code changed.

## Scope and limits

Inspected the Firestore query call sites in the current testing branch, including `home.html`, `members.html`, `member.html`, `businesses.html`, `business.html`, `public-member.html`, `member-connections.html`, `notifications.html`, `community.html`, and `communication.js`.

This is a source-code audit, not a live Firestore index export. It does not prove which indexes already exist in the Firebase project. Firestore may also return a console link for a missing composite index when a query is executed.

## Query inventory

| Area | Query shape found | Index assessment |
|---|---|---|
| Home feed | `posts` ordered by `createdAt desc`, limit 30; pagination adds `startAfter` | Normally covered by a single-field index on `createdAt`; cursor pagination uses the same query index. |
| Live home feed | Same `posts` order and limit | Same single-field index as the home feed. |
| Post comments | `posts/{postId}/comments` ordered by `createdAt asc` | Normally covered by the single-field `createdAt` index. |
| Approved business highlights | `businesses` where `status == approved`, limit 5 | Single equality filter; normally covered by a single-field index. |
| Member discovery | `publicProfiles` ordered by `displayName`, limit 50; pagination adds `startAfter` | Normally covered by a single-field `displayName` index. |
| Business owner listings | `businesses` where `ownerId == uid` | Single equality filter; normally covered by a single-field index. |
| Business reviews | `reviews` where `businessId == id` and `status == approved` | **Composite-index candidate.** Confirm the exact query in the emulator/console before adding an index. |
| Business followers | `follows` where `targetId == businessId` and `targetType == business` | **Composite-index candidate.** |
| Member followers | `follows` where `targetId == uid` and `targetType == user` | **Composite-index candidate.** |
| Member following | `follows` where `followerId == uid` and `targetType == user` | **Composite-index candidate.** |
| Notifications: followers | Same two-filter `follows` target query | Same composite-index candidate as member followers. |
| Notifications: business followers | Same two-filter `follows` target query per business | Same composite-index candidate as business followers. |
| Notifications: conversations | `conversations` where `participants array-contains uid` | Single array membership filter; normally covered by a single-field index. |
| Notifications: authored posts | `posts` where `authorId == uid`, limit 25 | Single equality filter; normally covered by a single-field index. |
| Public member statistics | `follows` target/follower queries with `targetType`; posts by `authorId` | Reuses the composite follow candidates above; post query is single-field. |
| Member connections | Followers/following queries with two equality filters | Reuses the composite follow candidates above. |
| Saved messages | Per-conversation messages where `savedBy array-contains uid` | Single array membership filter; normally covered by a single-field index. |
| Conversation export | Messages ordered by `createdAt asc` | Normally covered by a single-field `createdAt` index. |
| Inbox | `conversations` where `participants array-contains uid` | Single array membership filter; normally covered by a single-field index. |
| Incoming calls | `calls` where `participants array-contains uid` | Single array membership filter; normally covered by a single-field index. |
| Community feed | `communityPosts` where `status == published`, ordered by `createdAt desc`, limit 50 | **Composite-index candidate:** equality on `status` plus ordering on `createdAt`. |
| Business activity | Posts where `authorId == ownerId`, or where `businessId == businessId` | Single equality filters; normally covered by single-field indexes. |

## Composite-index candidates to verify

These are candidate definitions derived from the source query shapes, not confirmed missing indexes:

1. `reviews`: `businessId ASC`, `status ASC`.
2. `follows`: `targetId ASC`, `targetType ASC`.
3. `follows`: `followerId ASC`, `targetType ASC`.
4. `communityPosts`: `status ASC`, `createdAt DESC`.

Firestore may require a different index configuration depending on the exact deployed query, collection scope, existing indexes, and any additional constraints. Do not publish these candidates without checking the Firebase index state and validating the queries.

## Important non-index findings

- Indexes do not fix Firestore Security Rules denials. The earlier audit found several current app writes that do not match the rules text supplied in the conversation.
- A query must satisfy the security rules for every document it could return; rules are not post-query filters.
- The `posts` home feed query currently has no country filter. The agreed Global Reach preference therefore remains a future feed-ranking requirement, not an implemented query.
- The business reviews query downloads approved reviews and sorts/filters them in the client. If review volume grows, a server-side ordering/pagination design may be needed; that is a product/performance decision, not an index fix by itself.
- The inbox and call listeners use array membership filters. Their authorization must remain participant-scoped in the rules.
- No index file was added because the repository currently has no confirmed Firestore indexes configuration, and the Firebase project's existing index state has not been exported.

## Safe next steps

1. Export or inspect the current Firestore indexes from the correct Firebase project.
2. Run the candidate queries against a Firestore Emulator using representative test data.
3. Record any actual missing-index errors and exact index links/configurations.
4. Add only confirmed indexes to a dedicated `firestore.indexes.json` file and wire it into `firebase.json` on this testing branch.
5. Test query permissions separately from index availability.
6. Review all changes before any production action. No production deployment or Firebase console publication is authorized by this audit.

## Change record

- Read-only inspection of source files on `gbd-global-social-rebuild-dec13`.
- No application code modified.
- No Firestore rules modified or published.
- No Firestore indexes created or published.
- No Firebase configuration modified.
- No deployment performed.
