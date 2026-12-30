# GBD Notifications: Trusted Backend Design

## Current findings
- `notifications.html` derives activity by querying follows, conversations, authored posts, comments, and business follows.
- Firestore deliberately denies client list access to `follows`; this protects private relationship edges but breaks follower queries in the current page.
- Read/unread IDs are stored in browser `localStorage`, so they do not synchronize between devices.
- Cloud Functions currently synchronize follow-count aggregates but do not create recipient-specific notification documents.

## Security objective
Keep `follows` private. Do not grant clients collection-list access to follow edges. Notification records must be written only by trusted Firebase Admin SDK functions and readable only by the intended recipient.

## Proposed Firestore document
Collection: `notifications`. Use deterministic IDs per source event, such as `follow_<followId>`, `like_<postId>_<actorUid>`, or `comment_<commentId>`, so retries are idempotent.

Fields:
- `recipientUid`: account receiving the notification.
- `actorUid`: account responsible for the activity.
- `type`: allow-listed event type (`follow`, `like`, `comment`, `message`, or `call`).
- `targetType`: allow-listed destination (`member`, `business`, or `post`).
- `targetId`: destination document identifier.
- `createdAt`: server timestamp.
- `readAt`: null until read, then a server timestamp.
- `schemaVersion`: integer for migration compatibility.

Do not copy private email, phone number, residential address, message body, or other private profile data into notification records. Resolve actor names from the safe public profile projection and use generic message/call wording.

## Authorization rules
- Recipient may read their own notification documents.
- Recipient may list notifications only with a query constrained to `recipientUid == request.auth.uid`.
- Recipient may update only `readAt`, and only to the server request time.
- Clients may not create or delete notification documents.
- Admin SDK functions create records after validating source events and recipients.
- Default catch-all deny remains in place.

## Trusted event processing
1. Follow-created trigger: recipient is the followed member, or the business owner for a business follow. Resolve actor name only from the safe public profile. Suppress self-events, missing/inactive accounts, and blocked pairs. Write a deterministic notification ID.
2. Post-like trigger: derive actor changes from the post's likes transition, not client-supplied notification payloads. Enforce block policy and avoid duplicate notifications.
3. Comment-created trigger: derive post owner and comment author from trusted documents; suppress self-notifications and blocked pairs.
4. Message/call notifications: derive participants and event metadata from conversation/message documents. Never expose message text in notification previews without a separate privacy review.
5. Use server timestamps and idempotent writes. Unfollowing must not erase an already delivered historical notification unless retention policy explicitly requires it.

## Client migration
- Replace broad `follows` listeners and derived activity generation with a query on `notifications` constrained by recipient UID and ordered by `createdAt`.
- Store read state in Firestore `readAt`, not localStorage. Local state may remain an optional UI cache.
- Paginate the feed; do not subscribe to every comment under every post.
- Use a generic fallback if an actor's public profile is unavailable.
- Add indexes only after finalizing the query shape.

## Required tests before release
- Recipient can read their own notification; another member cannot read or query it.
- Client cannot create, delete, or change notification fields other than `readAt`.
- Client cannot mark another recipient's notification read.
- Trigger ignores malformed follows, missing recipients, self-events, inactive accounts, and blocked pairs.
- Duplicate trigger delivery creates one notification and never resets existing `readAt`.
- User-follow and business-follow notifications resolve the correct recipient.
- No private account fields appear in notification payloads.
- Notification UI paginates and read state synchronizes across two signed-in devices.

## Release boundary
This is a design specification only. It does not change Firestore rules, create Cloud Functions, migrate records, or deploy anything. Implement and test on the review branch first. Production remains untouched until explicit release approval.
