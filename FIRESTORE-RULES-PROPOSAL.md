# Firestore rules correction proposal (review only)

**Status:** review notes only. The complete deployed Firestore rules export is still missing. The only rules text previously supplied was the default locked configuration (`allow read, write: if false`).  
**Production impact:** none. No Firebase rules have been published.  
**Deployment boundary:** keep the rules file out of Firebase deployment configuration until emulator tests and owner approval are complete.

## Source received

Only the default locked rules snippet was supplied in chat. The actual deployed rules export—including match blocks for users, public profiles, businesses, posts, conversations, messages, calls and admin collections—has not been provided or verified. The collection list below is inferred from application code and prior audit notes; it is not proof of the live rules. Do not create a replacement ruleset from these notes. Obtain and inspect the complete deployed rules first.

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

The complete deployed rules text has not been received. No corrected full rules file has been published or wired into Firebase deployment configuration. The next implementation step is to create the complete corrected rules file and emulator tests on the isolated review branch, compile and run those tests, review the diff, and request explicit approval before any live Firebase rules publication.