# GBD Notification Centre and Cross-Module Audit

**Branch:** `gbd-global-social-rebuild-dec13`  
**Scope:** Read-only source inspection of `communication.js`, `settings.js`, and `notifications.html`.  
**Purpose:** Identify notification, inbox, and account-preference behavior that must be represented in the canonical data model and protected by Firestore/Worker authorization.

## Findings

### 1. Notification read state is device-local, not account-synchronized
The notification centre stores read IDs in browser `localStorage` under a user-specific key. “Mark all as read” constructs IDs from the currently loaded follows, conversations, business followers, likes, and comments, then updates the local set. It does not write read state to Firestore in the inspected implementation. Consequences:
- Read/unread state can differ across devices and browsers.
- Clearing site data can reset the local read state.
- IDs derived from current query results may not represent older or newly-arriving activity consistently.
- A durable cross-device design needs a per-user notification/read-state record or per-notification recipient state, with the user allowed to update only their own read state.

### 2. The notification centre synthesizes activity from multiple collections
The page builds activity from follow records, conversations, posts/comments/likes, and business followers rather than reading one canonical notification collection. This creates multiple query paths and listener lifecycles. The rules and indexes must authorize each query narrowly and ensure a user only receives activity concerning their own account/content. A future notification collection could simplify pagination, deduplication, retention, and read state, but migration must preserve existing activity and avoid duplicate alerts.

### 3. Push registration logic is duplicated
Both `settings.js` and `communication.js` register the service worker, fetch the VAPID public key, create/reuse a browser PushSubscription, obtain a Firebase ID token, and POST the subscription to the notification Worker. Two implementations can drift in error handling, refresh behavior, device cleanup, and status reporting. Prefer one shared registration module called by Settings and messaging/calling. The Worker source remains unavailable in this repository, so server-side token verification, subscription ownership, recipient authorization, rate limits, and deletion behavior remain unverified.

### 4. Push and in-app notifications are separate delivery paths
The app uses a Cloudflare Worker for Web Push, while the notification centre derives in-app activity from Firestore. A successful push request must not be treated as proof that a notification was durably recorded or read. The backend should authenticate the caller, verify the caller is allowed to notify the target, and avoid trusting client-supplied sender names, target UIDs, conversation IDs, or message IDs without checking the related Firestore records.

### 5. Saved-message retrieval is a fan-out query
The messaging module iterates through the currently loaded conversations and queries each conversation's messages where `savedBy` contains the current UID. This can create many sequential reads, may omit conversations not yet loaded into the inbox list, and requires participant-only message query rules for every conversation. A dedicated per-user saved-message index can improve retrieval, but writes must be atomic/validated so users cannot save messages from conversations they cannot access or forge message references.

### 6. Conversation export includes message content and media URLs
The export function reads the active conversation's message collection and writes text plus image/audio URLs into a downloadable text file. Firestore must enforce participant-only reads; the UI's active conversation state is not an authorization boundary. Users should be clearly informed that exported files may contain sensitive conversation content and media links, and that downloaded copies are outside GBD's subsequent access controls.

### 7. Block and report controls are client-side workflows
The messaging module reads/writes the signed-in user's `blockedUsers` list and creates contact reports. Blocking currently disables composer/call controls in the client, but server-side rules/Worker checks must also prevent prohibited message/call creation where the product policy requires blocking to apply. Report creation should allow the reporter to create a bounded report but prevent the reporter from changing review status, moderation notes, or administrator decisions.

### 8. Bulk deletion relies on client-side ownership filtering
The bulk-delete UI filters selected IDs through a client-side `ownMessageIds` list before batching updates. Client-side filtering is useful for presentation only. Firestore must verify each message's original sender is the authenticated user, restrict the mutable fields to the approved deletion transition, and prevent changes to sender identity, creation time, conversation membership, or unrelated receipt fields. Large batches also need predictable partial-failure handling and an explicit upper bound.

## Implementation requirements

1. Define whether notification read state is device-local or synchronized across all signed-in devices; the current implementation is device-local.
2. Inventory every notification source/query and add least-privilege query rules and required indexes before changing the notification model.
3. Consolidate push subscription registration into one shared module.
4. Obtain and audit the Cloudflare Worker source/configuration before approving its security; do not include secret values in repository files.
5. Design participant-scoped saved-message retrieval and message-export permissions.
6. Enforce blocking, reporting, message deletion, and call authorization at Firestore/Worker boundaries, not only in UI code.
7. Add Emulator Suite tests for cross-user notification reads/writes, read-state isolation, subscription ownership, saved-message references, conversation export access, report tampering, blocked-user messaging, and bulk-delete ownership.

## Limitations and change record

- This is a static source audit of the named files, not a live runtime or security penetration test.
- No browser tests, Firestore Emulator tests, Cloudflare Worker tests, or production requests were run.
- No application code, Firestore rules/indexes, Firebase data, Worker settings, or production deployment were changed.
