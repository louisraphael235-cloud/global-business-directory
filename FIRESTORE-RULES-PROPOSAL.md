# Firestore rules correction proposal (review only)

**Status:** exact deployed rules text supplied by the project owner; this document records the proposed narrow changes.  
**Production impact:** none. No Firebase rules have been published.  
**Deployment boundary:** keep the rules file out of Firebase deployment configuration until emulator tests and owner approval are complete.

## Source received

The complete Firestore rules text was supplied in chat. It includes account controls, businesses, users, public profiles, usernames, reviews, favorites, support reports, posts, follows, conversations, messages, reports, calls/signaling, directory categories, announcements, admin activity, and a default deny. Preserve all of those match blocks and existing restrictions when preparing the complete corrected file. Do not reconstruct or replace unrelated policies.

## Finding 1 — mark-unread is denied

The current `validUnreadCountsChange()` accepts:
- an increment of exactly one for the other participant; or
- a change to the signed-in user's own unread count where the new value is zero.

It does not allow the current participant to mark their own count from zero to one.

Add this as a third OR branch inside the existing helper, preserving both current branches and all surrounding participant/map/key checks:

```firestore
|| (
  request.resource.data.get('unreadCounts', {}).diff(
    resource.data.get('unreadCounts', {})
  ).affectedKeys().hasOnly([request.auth.uid])
  && resource.data.get('unreadCounts', {}).get(request.auth.uid, 0) == 0
  && request.resource.data.get('unreadCounts', {}).get(request.auth.uid, 0) == 1
)
```

This permits only the signed-in participant's own 0-to-1 transition. It does not permit arbitrary positive values or changes to the other participant's count. The existing clear-to-zero branch remains unchanged.

## Finding 2 — missed-call history is denied by the normal message allowlist

The review-branch writer creates the following exact event shape in a batch with the conversation preview update:

- Required ordinary fields: `senderId`, `senderName`, `text`, `createdAt`
- Event fields: `callEvent`, `callAudienceUid`, `callDirection`, `callPeerName`, `callType`, `callStatus`, `callId`

The ordinary message rule's `hasOnly(...)` correctly rejects these extra fields. Do **not** weaken that allowlist. Add a separate event alternative to `allow create` for messages.

### Dedicated event validation requirements

The new alternative should:

1. Require `isConversationMember()` and an existing parent conversation with exactly two participants.
2. Require the event document's keys to be exactly the 11 fields listed above.
3. Require `senderId == request.auth.uid` and `callAudienceUid == request.auth.uid`.
4. Require `callEvent == true`, `callStatus == 'missed'`, direction in `['caller','callee']`, and type in `['voice','video']`.
5. Validate sender name and peer name as strings of at most 100 characters, text as a non-empty string of at most 2,000 characters, call ID as a non-empty string, and `createdAt == request.time`.
6. Require the referenced `calls/{callId}` document to exist.
7. Require the call's `conversationId` to equal the parent conversation ID; caller and callee IDs to be the two parent participants; and the call's two-element participants list to contain both parent participants.
8. For `caller` direction, require the authenticated audience to equal `callerId` and `callPeerName == calleeName`. For `callee` direction, require the authenticated audience to equal `calleeId` and `callPeerName == callerName`.
9. Require the referenced call to be `status == 'ended'` and have no `acceptedAt` field. This rejects events for ringing calls and calls that were accepted and later ended.

The rules should use the referenced call document's actual fields for peer-name matching. Keep the existing normal-message create validation intact as a separate OR alternative.

### Important residual behavior to resolve before release

The supplied calls update rule permits either participant to change a ringing call to `ended`. The current client listener interprets any ended call without `acceptedAt` as missed for both participants. Consequently, a participant who cancels a ringing call quickly may cause the other participant's client to record a missed-call event even if it was not genuinely unanswered. The event rule above validates identity, conversation, call type, and terminal state, but cannot prove the call rang long enough or distinguish cancellation from timeout. Do not claim this distinction is solved. A follow-up should make call outcomes explicit (for example, a distinct missed state written only after a defined ringing timeout) and update both client logic and rules together.

## Atomicity and batch compatibility

The current review-branch `recordMissedCallInDM()` writes the event message and conversation preview/timestamp in one Firestore write batch. The event rule must authorize the message create, and the existing conversation update rule must authorize the preview update. Both operations then succeed or fail together. The event rule must not broaden conversation update permissions.

## Required emulator test matrix

- Own unread count: 0→1 allowed; 1→0 allowed; 0→2 denied; changing the other participant's count denied.
- Other participant unread increment by exactly one remains allowed; jumps by more than one denied.
- Normal text, image, audio, and forwarded message payloads still pass their existing contract; arbitrary extra fields remain denied.
- Caller and callee can each create only their own event copy for an ended, never-accepted call.
- Deny event for ringing call, accepted-then-ended call, unknown call ID, different conversation, mismatched participant list, spoofed sender, wrong audience, wrong direction, altered peer name, invalid type/status, oversized strings, and extra fields.
- Verify the event and conversation preview batch is atomic when either write is denied.
- Re-run conversation creation, receipts, savedBy, edits, delete-for-everyone, forwarding, typing, archive, mute, pin, wallpaper, call status transitions, and signaling tests to catch regressions.

## Release boundary

The complete rules text has been received, but no corrected full rules file has yet been published or wired into Firebase deployment configuration. The next implementation step is to create the complete corrected rules file and emulator tests on the isolated review branch, compile and run those tests, review the diff, and request explicit approval before any live Firebase rules publication.

## Finding 3 — normal member profile details need separate privacy tiers

The current `users/{uid}` update allowlist does not include the new profile fields, and `publicProfiles/{uid}` is readable by every active signed-in member. Do not put private or friends-only values in `publicProfiles`, and do not broaden its read rule.

Use three documents with the same owner UID:

- `users/{uid}`: private profile details and the owner’s privacy selections; owner/admin only, following the existing private-user access pattern.
- `publicProfiles/{uid}`: only fields whose selected visibility is `public`, plus the existing public identity fields. Keep its current signed-in read restriction.
- `friendProfiles/{uid}`: only fields whose selected visibility is `friends`; readable only by the owner/admin or a signed-in user with an accepted friendship in `friendships`.

Store each profile field as a value plus an explicit visibility selection in the private owner document. The client must split values into the public and friends documents based on those selections; when a field changes to `onlyMe`, remove it from both shared documents. Never rely on client-side hiding as security.

### Profile fields covered

- Personal introduction / About
- Work and employment
- Business and professional details (separate from the existing business listing)
- University / higher education
- Secondary school
- Primary school

Each field has its own visibility value: `public`, `friends`, or `onlyMe`. The default for newly added fields must be `onlyMe` until the member chooses otherwise.

### Friendship data model and validation

Use `friendRequests/{requestId}` and `friendships/{pairId}`. A request records `fromUid`, `toUid`, `status`, `createdAt`, and timestamps for its response. Only the sender may create a pending request to another active user; only the recipient may accept or reject it; participants may cancel their own pending request. A friendship record is created only by the recipient's valid acceptance, contains the two distinct UIDs in canonical sorted order, and cannot be client-created by an unrelated user. A friendship is removed only by one of its two members. A request must not be accepted by its sender or by a third party.

The `friendProfiles` read rule must verify an existing friendship record for the requesting UID and profile owner. Following a member must never grant friends-only access. Do not use `follows` as a substitute.

### Release and test requirements

Keep the existing rules unchanged while preparing this design. Before enabling the profile UI, merge these narrowly scoped match blocks and field allowlists into the complete owner-supplied rules text, then test owner/public/friend/non-friend access, each privacy transition (public→friends, friends→onlyMe, public→onlyMe), pending/rejected requests, acceptance, cancellation, and unfriending in the Firestore Emulator. Confirm that a follower without an accepted friendship cannot read `friendProfiles`. Do not deploy production rules without explicit owner approval.


## Finding 4 — registration email and phone are owner-only account details

The email address and phone number used for registration belong in the member's own profile editor under a clearly labelled **Contact & account details** section. They are not public profile fields and are not friends-only fields.

- Display the authenticated Firebase user's current email and phone number only on the signed-in owner's own profile.
- Read these values from Firebase Authentication (currentUser.email and currentUser.phoneNumber) as the source of truth; do not copy them into publicProfiles, friendProfiles, follower data, or profile search indexes.
- If the app needs a Firestore copy for account-management workflows, keep it only in the existing owner-private users/{uid} document, and allow reads only to that same UID (plus the existing trusted admin path where already required). Do not broaden access.
- The profile UI must not fetch or render another member's registration email or phone. Public profile pages must never request these values.
- The owner may see and manage account contact details, but changing an email or phone must use Firebase Authentication's verified update flow; editing the display field alone must not change the login credential.
- Add emulator tests proving the owner can read their own account details and a friend, follower, unrelated signed-in user, and signed-out visitor cannot read them.

Default visibility: **Only me**, locked to that setting. No selector may expose email or registration phone to Public or Friends.


## Finding 5 — concrete implementation contract for personal profile fields and friendships

This section fixes the document shapes so the client and rules can be implemented consistently. It does not change the production database.

### Private owner document

Extend the existing `users/{uid}` document with one `profileDetails` map and one `profileVisibility` map. Keep the existing top-level registration `email` and `phoneNumber` private; they are never copied into shared profile documents.

Allowed `profileDetails` keys:
- `about`
- `work`
- `professionalBusiness`
- `university`
- `secondarySchool`
- `primarySchool`

Each value is a string (maximum 1,000 characters per field). `profileVisibility` must contain exactly those six keys, each with one of `public`, `friends`, or `onlyMe`. Missing/new values default in the client to an empty string and `onlyMe`. Firestore rules validate the maps, key allowlists, and string sizes; they must not accept arbitrary nested keys.

The owner update allowlist gains only `profileDetails` and `profileVisibility` in addition to the existing permitted fields. Preserve the existing UID/email/role/createdAt immutability checks, timestamp check, preferences validation, and blockedUsers one-item change validation. The rules must also ensure a caller cannot change the email or phone by changing profile fields.

### Shared profile projections

`publicProfiles/{uid}` retains the existing public identity fields and gains only the six optional profile detail fields when their visibility is `public`. It must never contain email, registration phone, `profileVisibility`, or any field set to `friends` or `onlyMe`.

`friendProfiles/{uid}` contains only the six optional profile detail fields selected as `friends`. It must never contain email, registration phone, public identity fields that are already served by `publicProfiles`, or `profileVisibility`. Owner/admin writes are validated against the owner's private `users/{uid}` document using `getAfter()` so a shared projection can only contain a value whose private visibility is currently set to `friends`. The public projection is validated the same way for `public` fields. When visibility changes away from a tier, the client must delete the corresponding field from that tier's document in the same batch as the private change. Rules should reject stale projection values where practical using `getAfter(users/{uid})`.

### Friendship records

Use these exact paths and fields:
- `friendRequests/{fromUid}_{toUid}`: `fromUid`, `toUid`, `status`, `createdAt`, and optional `respondedAt`. Status is `pending`, `accepted`, or `rejected`.
- `friendships/{lowerUid}_{higherUid}`: `members` (two distinct UIDs in lexicographic order), `createdAt`, `createdBy`. The document ID is the same two UIDs joined with an underscore in that order.

A sender can create only their own pending request to another existing user. Only the recipient can change a pending request to accepted/rejected, with `respondedAt == request.time`. The accepted request update and friendship creation must occur atomically in one batch. The friendship create rule must verify the pre-existing request was pending and the post-batch request is accepted by the recipient; the request update rule must verify the post-batch friendship exists with exactly the two request participants. Neither side may be created independently. Either friendship member may delete the friendship. A rejected request cannot create a friendship. No client may edit friendship members or timestamps after creation.

### Read authorization

The `friendProfiles/{profileOwnerUid}` read rule allows:
- the profile owner;
- the existing admin path; or
- an active signed-in user whose UID is one of the two members in the canonical friendship document joining that UID and `profileOwnerUid`.

It does not consult `follows`. A follower without a friendship document is denied. Signed-out visitors are denied under the existing `isActiveUser()` policy.

### Email and phone

The current rules already keep `users/{uid}` owner/admin readable and prohibit other members from reading it. Keep that restriction unchanged. The client should read the signed-in owner's registration email and phone from Firebase Auth; no email/phone field is added to either shared profile document. If the current `users` document retains its existing `email` and `phoneNumber` fields, they remain owner-private and must remain immutable from the profile editor.

### Emulator cases before UI wiring

- Owner can read and update all six private fields and visibility choices.
- Another member cannot read `users/{uid}`.
- Public member can read only values in `publicProfiles`; no friends/onlyMe values are present.
- Accepted friend can read only `friendProfiles`; non-friend follower cannot.
- Pending, rejected, cancelled, self-directed, duplicate, and third-party friend requests cannot create friendship access.
- Friendship creation without the matching atomic acceptance is denied; acceptance without the matching friendship is denied.
- Public→friends, friends→onlyMe, public→onlyMe, and friends→public transitions remove old projection values and publish only the selected tier.
- Email and registration phone never appear in either shared document.
- Re-run the full existing messaging, call/signaling, business, feed, and account-control regression suite.


## Correction after re-checking the exact rules pasted on 23 December 2026

The earlier Findings 1 and 2 above were based on a different rules snapshot and are **not applicable to the exact rules now supplied**. Do not apply those two proposed patches:

- `validUnreadCountsChange()` in the supplied rules already includes the own-unread 0→1 transition, as well as the existing own-count clear-to-zero and other-participant increment branches. No unread-count patch is needed based on this snapshot.
- The supplied `messages/{messageId}` rules already include `validMissedCallEvent()` as a separate OR alternative to ordinary message creation. It validates missed, declined, and completed call-event variants, and references the parent call and conversation. Do not add a duplicate missed-call rule or weaken the ordinary message allowlist.

The exact rules snapshot still needs a careful audit of the call-event semantics. In particular, the client/rules contract should be checked for whether declined/completed event variants and `callDurationSeconds` are actually written by the current client. The existing rule is broader than the earlier proposal's missed-only event design, so preserve it until the client implementation and emulator tests are checked together.

## Friendship acceptance schema clarification — required before rules implementation

The original Finding 5 request schema did not include a field that proves who accepted a request. For safe atomic acceptance, add a required `respondedBy` field to a responded request (and keep it absent while pending):

- Pending request: exactly `fromUid`, `toUid`, `status`, `createdAt`; status is `pending`.
- Accepted/rejected request: those fields plus `respondedAt` and `respondedBy`; `respondedBy == toUid` and `respondedAt == request.time`.
- Only the recipient may transition pending to accepted/rejected. The friendship create rule must require the pre-batch request to be pending and the post-batch request to be accepted with `respondedBy == toUid`. The request update rule must require the post-batch canonical friendship to exist with exactly the two participants.
- Sender cancellation is a delete of their own pending request only. It cannot create a friendship.

This is a schema clarification to the proposal, not a change to the user's current database or deployed rules.

## Current implementation checkpoint

The full original rules text is now available in the conversation and has been re-read. The repository has no `firestore.rules` file yet. The current `firebase.json` configures only Realtime Database rules (`database.rules.json`) and Hosting; it does not configure Firestore rules. Keep this unchanged until the complete Firestore file and emulator suite exist. Do not deploy or connect the rules to a production deployment command at this stage.

The next safe implementation step is to author the complete rules file from the just-supplied source, adding only the validated profile privacy/friendship blocks and profile field allowlists. Then compile and run emulator tests before wiring any deployment configuration. Existing business, feed, messaging, calls, and signaling blocks must remain unchanged except for changes justified by failing regression tests.
