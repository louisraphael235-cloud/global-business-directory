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

## Finding 3 — per-user “Delete for me” requires a narrowly scoped message update

The review-branch client now stores the current user's hide choice on the message as a map entry:

```js
{ ["hiddenFor." + request.auth.uid]: true }
```

The chat listener omits a message only when `hiddenFor[me.uid] == true`. The other participant's copy remains visible. The bulk “Delete for me” action uses the same per-user map field. “Delete for everyone” remains the existing sender-only tombstone action.

Add the following as another OR alternative to the existing message `allow update` expression. Keep all existing update alternatives and the surrounding conversation-member requirement intact:

```firestore
|| (
  request.resource.data.diff(resource.data).affectedKeys().hasOnly(['hiddenFor'])
  && request.resource.data.get('hiddenFor', {}).diff(
    resource.data.get('hiddenFor', {})
  ).affectedKeys().hasOnly([request.auth.uid])
  && request.resource.data.get('hiddenFor', {}).get(request.auth.uid, false) == true
  && resource.data.get('hiddenFor', {}).get(request.auth.uid, false) != true
)
```

This permits a participant to add only their own UID with value `true`; it does not permit changing another person's hide flag, removing an existing flag, editing message content through this branch, or changing any other top-level field. Do not add a new subcollection or broaden read access.

### Required tests for this branch

- Participant A can set only `hiddenFor.A = true`; participant B can still read and render the message.
- Participant B can independently set `hiddenFor.B = true`; A's existing hide flag remains unchanged.
- Reopening or refreshing each user's chat keeps their own hidden message hidden.
- Deny setting another UID's flag, setting the value to false, removing a flag, changing message text in the same update, or changing any other field alongside `hiddenFor`.
- Verify both single-message and bulk “Delete for me” actions for text, image, and voice messages.
- Verify “Delete for everyone” still follows the existing sender-only tombstone rule and remains visible as the deleted-message notice to both participants.


## Finding 4 — member profile visibility is not enforced

The Settings page stores `preferences.profileVisible` in the private `users/{uid}` document, but the review branch's Discover page previously queried all `publicProfiles` without a visibility filter. The profile page also reads a selected public profile directly. A UI-only filter is not sufficient: Firestore rules must prevent a signed-in member from reading a profile whose `discoverable` field is not exactly `true`.

### Review-branch client changes

The review branch now:
- Writes `publicProfiles/{uid}.discoverable` when the member changes the visibility setting.
- Keeps `discoverable: false` when a hidden member edits their display name or profile.
- Makes profile synchronization respect `users/{uid}.preferences.profileVisible`.
- Queries Discover with `where("discoverable", "==", true)`.
- Checks `discoverable === true` before rendering a direct public profile.
- Treats older public-profile documents with no `discoverable` field as not discoverable until the owner explicitly enables visibility.

### Required Firestore rules change (not deployed)

Preserve the existing `publicProfiles/{userId}` match block and its current owner/admin write restrictions. Narrow reads so:
- An authenticated owner can read their own profile document even when it is private.
- An administrator can read profiles according to the existing admin policy.
- Other signed-in members can read a profile only when `resource.data.discoverable == true`.
- Collection queries by ordinary members are allowed only when they constrain `discoverable == true`; the client query now includes this exact equality filter.
- A profile owner may set `discoverable` to a boolean while retaining all existing field validation and ownership checks. Do not let a non-owner set or change this field.

Firestore rules do not filter query results. The Discover query must include the visibility constraint, and the rule must require the same constraint for list access. Direct document reads must also be restricted; otherwise a hidden profile can still be opened by guessing its document ID.

### Required emulator tests

- Owner can read their own profile whether discoverable is true or false.
- Another signed-in member can read a profile with `discoverable == true`.
- Another signed-in member cannot get a profile with `discoverable == false`, a missing field, or a non-boolean value.
- A query constrained to `discoverable == true` succeeds for ordinary members.
- An unfiltered query of `publicProfiles` fails for ordinary members.
- Non-owner attempts to change `discoverable` fail.
- Owner can turn visibility off, and the profile immediately disappears from Discover and direct profile links.
- Owner can turn visibility back on, and the profile becomes discoverable again.
- Editing a private profile's name, photo, cover, or bio does not republish it.

**Release blocker:** the current Firebase Console Firestore rules have not been changed or emulator-tested for this visibility policy. Do not deploy the client privacy changes until the matching rule restrictions are added and tested.

## Finding 5 — rejected business listings cannot be resubmitted by their owner

The current business owner portal tells rejected owners to edit their listing before resubmitting, but its edit handler updates business details without changing `status`. The existing Firestore business-owner update policy (previously supplied by the project owner) requires `request.resource.data.status == resource.data.status`, while administrator status changes are limited to `approved` or `rejected`. Therefore, simply changing the client to write `status: "pending"` would be rejected by the current rules.

**Required coordinated correction before enabling resubmission:**

- Permit an authenticated business owner to change only `status` from `rejected` to `pending`, while keeping `ownerId` unchanged.
- Keep all existing owner field restrictions and validation for business details, photos, and verification requests.
- Keep administrators as the only actors who can approve or reject listings.
- In the owner portal, when saving edits to a rejected listing, submit the updated details and the `rejected` → `pending` transition together; show a clear “Resubmitted for review” message only after Firestore confirms the write.
- Test that owners cannot approve their own listings, change another owner's listing, or move an approved listing back to pending.

**Release blocker:** do not enable the client resubmission transition until the exact production Firestore rules have been updated and tested. The full live rules are not stored in this repository, and this proposal does not deploy or change Firebase rules.
