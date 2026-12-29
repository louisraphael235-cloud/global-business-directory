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

## Finding 3 — an ended, never-accepted call does not prove it was missed

### Confirmed client paths

The current review-branch `messages.html` has three materially different paths that currently converge on `status: "ended"` without `acceptedAt`:

- The caller can end a still-ringing call using `endLiveCall()`. This is a cancellation, not proof that the callee missed it.
- `acceptLiveCall()` catches media/signaling setup failures and also attempts to write `status: "ended"`. This is a failed setup, not a missed call.
- The call listener currently treats every `ended && !acceptedAt` call as missed for the callee.

The last rule can therefore create false missed-call history and alerts. The existing event validator's `ended && !acceptedAt` check has the same ambiguity.

### Safe outcome model required before client changes

Do not solve this by simply suppressing all short calls or by trusting a browser to label its own call as missed. Use an explicit server-authoritative outcome:

| Outcome | Meaning | Who may set it |
|---|---|---|
| `missed` | The call remained ringing past the configured unanswered timeout and was never accepted | Trusted backend only |
| `cancelled` | The caller cancelled while the call was still ringing | Caller, subject to rules |
| `declined` | The callee explicitly rejected the ringing call | Callee, subject to rules |
| `failed` | Call setup failed before acceptance | The participant reporting the failure, with constrained transition rules |
| `completed` | The call was accepted and later ended | Existing accepted-call flow, subject to duration validation |

Recommended representation: add a constrained `callOutcome` field to the call document, with the allowed values above, and validate its relationship to `status`, `acceptedAt`, and the authenticated participant in Firestore rules. Keep the existing `status` field for call lifecycle/signaling compatibility. Do not allow a client to set `callOutcome: 'missed'`.

A trusted scheduled backend task should query eligible ringing calls after the unanswered timeout, re-read each candidate transactionally, and set `status: 'ended'` plus `callOutcome: 'missed'` only if it is still ringing and has no `acceptedAt`. The timeout duration must be one documented product setting. The backend must be idempotent and must not overwrite a call that was accepted, declined, cancelled, or failed in the meantime.

### Required client behavior after the schema and backend are approved

- The callee receives a missed-call alert only for `callOutcome === 'missed'`.
- The caller may receive a “No answer” history entry only for `callOutcome === 'missed'`.
- `cancelled` creates no missed-call alert; it may create a neutral cancellation history entry if desired.
- `declined` keeps the existing declined-call wording and must not also create a missed-call alert.
- `failed` must show a setup-failed message, not a missed-call alert.
- `completed` remains ordinary completed-call history.
- Event creation must be deterministic/idempotent per call and audience, and must remain compatible with the dedicated call-event validation.

### Release blockers

1. The existing deployed rules text must be updated narrowly to validate the new outcome field and backend-only missed transition. Do not deploy rules from this proposal.
2. A trusted backend timeout processor must be implemented and tested; the current client-only listener cannot authoritatively determine that a call timed out.
3. Add emulator tests for caller cancellation, callee decline, media setup failure, accepted call completion, genuine unanswered timeout, and races where acceptance occurs as the timeout fires.
4. Update the client listener only after the schema and backend contract are settled.
5. Confirm the notification history and push pipeline with two test accounts and separate devices.

**Current status:** investigation and design only. No call-ending code, Firestore rules, Cloudflare Worker, or production configuration was changed by this finding.

## Finding 4 — the existing call-notification Worker is not in this repository

Prior deployment details recovered from the project history:

- Existing Cloudflare Worker: `gbd-call-notifications`
- Production endpoint: `gbd-call-notifications.louisraphael235.workers.dev`
- It is deployed directly from the Cloudflare Dashboard; no Git repository is connected.
- The last recorded deployment was Ready, deployment `63e2f492`.
- The recorded Worker settings include `GBD_CALL_SUBSCRIPTIONS` and Firebase/VAPID configuration.
- The last recorded Cloudflare settings showed **no Cron triggers configured**.
- The only Worker source fragment previously shared in chat was `const PROJECT_ID = "global-business-director-7b2ee";`; the complete current Worker source has not been supplied or recovered.
- A previous repository search did not find the Worker source or its endpoint implementation in this Git repository.

### Implementation decision

Do not create a replacement Worker, overwrite the production Worker, or guess its current source. The trusted timeout processor cannot be safely implemented as a patch until the existing Worker source and its current authentication/Firestore access pattern are inspected.

The next implementation handoff is to retrieve the complete current code from Cloudflare Dashboard → Workers & Pages → `gbd-call-notifications` → Edit code, together with its current bindings/secrets names and deployment settings. Secret values must not be copied into chat. Once the source is available, build and validate the timeout handler as a review-only change first, then add a scheduled trigger only after the code and security checks are ready.

**Current status:** backend implementation is blocked by unavailable source and the absence of a configured Cron trigger. No Worker code, binding, trigger, or production deployment was changed.


## Finding 5 — the review branch still targets the legacy Firebase project

A fresh inspection of the exact review-branch configuration confirms:

- `.firebaserc` default project is `global-business-director-7b2ee`.
- `firebase.json` currently configures Realtime Database rules only; it does not declare a `firestore.rules` file.
- The review-branch `member.html` Firebase initialization also uses `global-business-director-7b2ee`.
- The owner has separately identified `gbd-rebuild` as the new Firebase project.

**Decision:** do not change `.firebaserc`, the client Firebase configuration, Firebase Hosting configuration, or deployment mappings as part of the Firestore rules audit. A review-only configuration must explicitly target `gbd-rebuild` and must remain separate from the existing default configuration. Before any emulator or integration test that connects to a Firebase project, verify the selected project ID in the command/configuration and ensure no production deployment command is run.

## Finding 6 — the current call client creates ambiguous missed-call events

A fresh source inspection confirms the client has a `recordMissedCallInDM(..., eventStatus)` helper and records a missed event when a call ends without `acceptedAt`. It also records a `declined` event on the rejected-call path. The call lifecycle code has separate accept and end handlers. This confirms the earlier conclusion: `status == 'ended'` and absence of `acceptedAt` are insufficient evidence of a genuine unanswered timeout.

**Decision:** do not widen Firestore rules to authorize client-generated `missed` events merely because a call is ended and unaccepted. The event must wait for a trusted backend outcome such as `callOutcome == 'missed'`; until that backend contract is implemented and tested, keep genuine missed-call event creation blocked rather than create false history. Preserve the existing declined-call path only if its exact event schema passes the dedicated validation.

## Review checkpoint — configuration and source verification

- Verified the repository's current Firebase default target and the member page's Firebase project ID.
- Verified that `firebase.json` does not yet map a Firestore rules source file.
- Verified the client-side call-event helper and its ambiguous ended/unaccepted behavior.
- No Firebase configuration, client code, Firestore rules, Worker, or production deployment was changed by this audit note.
