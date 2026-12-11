# Firestore rules correction proposal (review only)

**Status:** proposal only — not deployable as a replacement ruleset.  
**Target:** the live Firestore rules supplied by the project owner and reviewed on 2026-12-11.  
**Production impact:** none. This file is not wired into `firebase.json`, and no Firebase rules were published.

## Why this is a proposal, not a complete replacement

The deployed rules were pasted into the chat, but the repository does not contain their source. The audit notes preserve the findings, not the complete original rules text. Reconstructing the entire ruleset from summaries would risk dropping protections for accounts, businesses, reports, calls, and admin collections. Therefore this document specifies the minimal changes and the required validation; it must be applied to the exact exported live rules file, preserving every unrelated match block.

## 1. Mark-unread permission

In the existing `validUnreadCountsChange()` helper, preserve the current recipient-increment branch and the current-user clear-to-zero branch. Add a narrowly scoped current-user mark-unread branch:

```firestore
// The signed-in participant may mark their own conversation unread once.
// Do not allow arbitrary positive counts or changes to another participant.
request.resource.data.get('unreadCounts', {}).diff(
  resource.data.get('unreadCounts', {})
).affectedKeys().hasOnly([request.auth.uid])
&& resource.data.get('unreadCounts', {}).get(request.auth.uid, 0) == 0
&& request.resource.data.get('unreadCounts', {}).get(request.auth.uid, 0) == 1
```

This branch should be OR-ed with the existing valid alternatives, not substituted for them. Keep the existing participant and active-account checks around the helper. The exact helper should be reviewed in context before insertion to avoid weakening its current map/key validation.

## 2. Missed-call history event: align writer and policy

The current `recordMissedCallInDM()` writer stores a call event in the conversation's `messages` subcollection. Its fields are `callEvent`, `callAudienceUid`, `callDirection`, `callPeerName`, `callType`, `callStatus`, and `callId`. The working branch now sets `senderId` and `callAudienceUid` to the authenticated participant for each participant's own event copy, and truncates `senderName` to 100 characters. The original sender-identity defect is corrected in the review branch; it still requires the dedicated event rule described below.

### Client correction already implemented on the review branch

For each participant's own event copy, the writer now uses the authenticated participant as the sender:

- `senderId: me.uid`
- `senderName: (me.displayName || me.email || "Member").slice(0, 100)`
- `callAudienceUid: me.uid`
- `callDirection`: `caller` or `callee` according to the signed-in participant
- `callStatus: "missed"`

Do not loosen the ordinary message branch. The event branch must be a separate, strict alternative in the message-create rule.

### Required dedicated rule checks

The event alternative must require all of the following before allowing creation:

1. Authenticated, active user is a participant in the parent conversation.
2. The event's `senderId` and `callAudienceUid` both equal `request.auth.uid`.
3. `callEvent == true`; `callStatus == "missed"`; `callDirection` is exactly `caller` or `callee`; `callType` is exactly `voice` or `video`.
4. The document contains only the ordinary event fields actually written by the client; require the event-specific fields and validate string lengths/types.
5. The referenced `calls/{callId}` document exists.
6. The referenced call's `conversationId` equals the parent conversation ID; its `callerId` and `calleeId` are exactly the two conversation participants; its `participants` list contains exactly those two UIDs.
7. The audience is the call's caller when direction is `caller`, or the call's callee when direction is `callee`; `callPeerName` must be the other participant's name from the call document.
8. The call is in the terminal missed state (currently `status == "ended"`) and has no `acceptedAt` field. Do not permit a call event while ringing or after an accepted call.
9. The event's `createdAt` is a server timestamp under the same timestamp policy as normal messages.

Use the existing calls rules and actual deployed call schema to express these checks with Firestore Rules document lookups. In particular, confirm the deployed call-update rule cannot let a participant fabricate or revert a call into the missed state after acceptance. If that cannot be guaranteed, use a server-created call-event record instead of trusting a client-created message event.

**Important:** the client normalizes `senderName` from the authenticated user's profile and truncates it to 100 characters. It derives `callPeerName` from the counterpart's call document fields. The rule should compare the peer name against the counterpart field in the referenced call document, not trust arbitrary client input.

## 3. Keep the normal message contract strict

Do not add the call-event fields to the ordinary message `hasOnly(...)` allowlist. Keep normal message creation subject to the existing sender, sender-name length, text/media, conversation-membership, and active-account validations. Implement the call event as a separately validated OR branch.

## 4. Existing client-side sender-name fix

The working branch truncates ordinary, forwarded, and missed-call event sender names to 100 characters, matching the reviewed rule's maximum. This change is on `overhaul/messaging-and-site-audit`, not production.

## 5. Required verification before any release

- Compile the exact merged rules with the Firebase Rules compiler/emulator.
- Add emulator tests proving a participant can mark their own unread count from 0 to 1, clear it to 0, and cannot set another user's count or arbitrary positive values.
- Prove the other participant's normal unread increment still works.
- Prove normal text/media messages still work and extra arbitrary fields are rejected.
- Prove both caller and callee can create only their own missed-call event for an ended, never-accepted call.
- Prove an event is denied for a ringing call, accepted call, unrelated call ID, different conversation, nonparticipant audience, spoofed sender, or altered peer identity.
- Re-test member-to-member and member-to-business conversations, receipts, edits, deletes, forwarding, saved messages, and call signaling with two real accounts.

## Release boundary

No live Firebase rules have been changed. No rules file has been added to Firebase deployment configuration. Do not publish until the complete exported live rules are merged with these narrowly scoped changes, reviewed, emulator-tested, and explicitly approved by the project owner.

## 6. Missed-call event and preview atomicity

- The review branch now writes the participant's missed-call event message and the conversation preview/timestamp in one Firestore batch. This prevents a successful event write followed by a failed preview update from leaving the conversation history and inbox preview out of sync.
- The batch does not bypass Firestore authorization: both writes must be permitted by the deployed rules. Until the dedicated missed-call event rule is integrated and tested against the exact exported live rules, the operation may still be rejected.
- This is a review-branch code change only; no live rules or production deployment changed.
