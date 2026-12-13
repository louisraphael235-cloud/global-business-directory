# GBD Call and Signaling Firestore Security Design

Status: design proposal only. This document does not change Firestore rules, application code, Firebase configuration, Cloudflare Worker configuration, or production services.

Branch: `gbd-global-social-rebuild-dec13`

## 1. Scope and evidence

This design is based on a read-only inspection of `communication.js` on the isolated testing branch and the Firestore rules text previously supplied by the project owner.

The inspected application operations include:

- Create a call document in `calls`.
- Query `calls` using `participants array-contains currentUserUid` to discover incoming and active calls.
- Read/watch an individual call document.
- Update call status and call type during accept, reject, end, and voice-to-video upgrade.
- Create signaling documents for offer, answer, ICE candidates, and video-upgrade offer/answer.
- Query/watch the call's `signaling` subcollection.

This is a source-based design, not proof of live Firestore rules or runtime behaviour. The current supplied rules do not include a `calls` match, so the call flow is not supported by that rules text as written.

## 2. Security objectives

1. Only the two participants recorded on a call may read it or its signaling.
2. Only a conversation participant may initiate a call, and the call must correspond to a conversation containing both participants.
3. A participant cannot change the caller, callee, participant list, conversation ID, creation time, or other immutable identity fields after creation.
4. Only valid call lifecycle transitions are permitted.
5. Signaling documents must be authored by the authenticated participant and addressed to the other participant.
6. Signaling payloads and document sizes must be bounded and structurally validated.
7. No broad authenticated-user access, public listing, or blanket admin access is permitted.
8. The rules must support the actual query shape used by the application; document-level get permission alone is insufficient for the incoming-call query.

## 3. Call document field groups

The current call creation code writes these fields:

- `conversationId`
- `callerId`
- `calleeId`
- `callerName`
- `calleeName`
- `participants` (two UIDs)
- `callType` (`voice` or `video`)
- `status` (initially `ringing`)
- `createdAt`

The application subsequently updates:

- `status` to `accepted`, `rejected`, or `ended`
- `acceptedAt` on acceptance
- `callType` from `voice` to `video` after an accepted video-upgrade exchange
- `updatedAt`

Before writing rules, inspect every call update path and confirm whether additional fields are written elsewhere. Treat names as display-only and never as authority for identity.

## 4. Proposed call lifecycle

| Current state | Requested next state | Who may request | Design condition |
|---|---|---|---|
| No document | `ringing` | Caller | Caller is authenticated; caller and callee are distinct; exactly two participants; both belong to the referenced conversation; type is voice or video |
| `ringing` | `accepted` | Callee | Authenticated user is the recorded callee |
| `ringing` | `rejected` | Callee | Authenticated user is the recorded callee |
| `ringing` | `ended` | Either participant | Either recorded participant may end/cancel |
| `accepted` | `ended` | Either participant | Either recorded participant may end |
| `accepted` | `accepted` with `callType: video` | Either participant | Only after the app's video-upgrade negotiation; both sides must follow the same agreed protocol |
| Any terminal state | Any other state | Nobody | Deny; a new call must use a new call document |

Important: Firestore rules cannot prove that a WebRTC negotiation truly succeeded. The client currently changes `callType` after receiving the relevant signaling message. A stronger design would move authoritative lifecycle transitions to a trusted backend or use a server-verifiable upgrade handshake. Do not treat a client-written `callType: video` as cryptographic proof that video is connected.

## 5. Call reads and queries

The application listens with:

```javascript
query(
  collection(db, "calls"),
  where("participants", "array-contains", me.uid)
)
```

The rules should allow a participant to read only call documents where their UID is in the stored two-member participant list. The query must include a constraint that Firestore can prove satisfies the rule. Do not enable unrestricted `list` access to make the listener work.

The application also reads/watches individual call documents. Permit `get` only when the authenticated UID is one of the two participants.

Do not assume a rule that checks a document's participants automatically makes every query valid. Verify the exact query against the Emulator Suite.

## 6. Signaling subcollection

Path:

`calls/{callId}/signaling/{signalId}`

Observed signaling kinds include:

- `offer`
- `answer`
- `ice`
- `upgrade-offer`
- `upgrade-answer`

Observed fields include:

- `senderId`
- `recipientId`
- `kind`
- `payload`
- `createdAt`

Proposed constraints:

- Parent call must exist.
- Authenticated user must be a participant in the parent call.
- `senderId` must equal `request.auth.uid`.
- `recipientId` must equal the other participant.
- `kind` must be in the explicit allowlist above.
- Payload must be a map with a bounded size and allowed shape for its kind.
- Offer/answer payloads should contain only expected SDP fields and bounded strings.
- ICE payloads should contain only expected candidate fields with bounded strings/numbers.
- Clients may read/list signaling only when they are participants in the parent call.
- Clients should not update or delete signaling documents unless a separately reviewed cleanup protocol requires it.
- Prevent a sender from writing arbitrary signal IDs or unbounded numbers of signaling records where practical; add server-side rate/size controls because rules alone cannot provide robust abuse throttling.

The current code uses a fixed document ID `offer` and `answer` for initial negotiation, and auto-generated IDs for ICE and upgrade messages. The rules must accommodate these observed patterns without allowing arbitrary data mutation.

## 7. Conversation relationship

Call creation first reads `conversations/{conversationId}` and checks that both UIDs are in its `participants` array.

The create rule should independently verify the same relationship against the database using a rules `get()` of the conversation document. Do not trust the client-side pre-check.

The conversation rules must also ensure the caller is a participant. Avoid broad conversation reads or broad call permissions.

## 8. Notification Worker compatibility

The Worker reads:

- `calls/{callId}`
- `conversations/{conversationId}`
- `publicProfiles/{uid}`
- `conversations/{conversationId}/messages/{messageId}`

The Worker currently forwards the caller's Firebase ID token to Firestore REST. Therefore, its Firestore reads are subject to that user's Firestore permissions. The caller can read the call and conversation as a participant, but public profile access and message access must also match the actual rules.

The supplied rules do not currently define `calls`, so the Worker call verification will fail under those rules. Do not work around this by giving all authenticated users access to all calls.

## 9. Important adjacent security findings

These are separate from Firestore call rules and must be addressed before production approval:

1. The TURN API key is embedded in client-side `communication.js`. Move credential issuance behind a protected service and rotate/restrict the exposed key as appropriate.
2. The notification Worker needs rate limiting, strict push endpoint validation, a per-user subscription cap, recipient block/preference checks, generic lock-screen message previews by default, and safe error responses.
3. Web Push subscription records need concurrency-safe update handling or a data model that avoids read-modify-write races.
4. The Worker must authenticate and authorize every notification request; never trust a client-supplied UID or display name.
5. Review account suspension/deletion and token revocation behaviour for notification delivery.
6. Do not store or log VAPID private keys, Firebase secrets, TURN secrets, or raw authentication tokens in source control.

## 10. Required emulator tests before rules approval

Use a dedicated demo Firebase project ID and local Auth, Firestore, and Realtime Database emulators. Never point these tests at the production project.

At minimum test:

### Call creation
- Signed-in caller creates a valid call with two conversation participants: allow.
- Caller creates a call for a conversation they do not belong to: deny.
- Caller invents a callee who is not in the conversation: deny.
- Caller equals callee: deny.
- Three or more participants: deny.
- Invalid call type/status or missing required fields: deny.
- Caller attempts to set another user's UID as caller: deny.

### Call reads and queries
- Caller reads own call: allow.
- Callee reads own call: allow.
- Unrelated signed-in user reads call: deny.
- Unauthenticated user reads call: deny.
- Participant query with `array-contains` their UID: allow.
- Query without participant constraint: deny.

### Status changes
- Callee accepts ringing call: allow.
- Callee rejects ringing call: allow.
- Either participant ends ringing or accepted call: allow.
- Unrelated user changes status: deny.
- Caller changes immutable participants/caller/callee/conversation fields: deny.
- Terminal call is reopened: deny.
- Invalid transition or unexpected field addition: deny.

### Signaling
- Participant creates correctly addressed allowed signal: allow.
- Non-participant creates or reads signal: deny.
- Sender spoofs `senderId`: deny.
- Sender addresses a third party: deny.
- Unknown signal kind: deny.
- Malformed/oversized SDP or ICE payload: deny.
- Signaling query by participant: allow.
- Unrestricted signaling query: deny.

### Worker integration
- Valid caller token + valid ringing call + correct recipient: notification request can pass authorization.
- Caller attempts to notify a non-participant: deny.
- Call is ended/rejected or recipient blocked: no push.
- Invalid/expired token: deny.
- Repeated requests hit rate limits.
- No message text is exposed in notification preview unless the recipient explicitly enables previews.

## 11. Implementation gate

Do not paste a partial `match /calls` snippet into production rules. Do not deploy any rules yet.

Before implementing, inspect the complete current `communication.js` and every call-related helper for all writes and fields; inspect the current full Firestore rules source from the actual test configuration; then write a complete rules file and emulator tests on the isolated branch. Verify the rules with automated emulator tests, review the diff, and obtain explicit approval before any production deployment.

No Firebase CLI commands, emulator runs, rules writes, Worker requests, production changes, or deployments were performed for this design.


## 12. Follow-up complete call-path inventory (read-only source inspection)

A further inspection of the call-related section of `communication.js` confirmed these additional operations and fields.

### 12.1 Initial negotiation and ICE writes

- Initial offer is written with `setDoc` to the fixed signaling document ID `offer`.
- Initial answer is written with `setDoc` to the fixed signaling document ID `answer`.
- ICE candidates are written with `addDoc` and contain `senderId`, `recipientId`, `kind: "ice"`, `payload: candidate.toJSON()`, and `createdAt`.
- Video upgrade offer and answer are written with `addDoc` and the same identity/timestamp fields, with kinds `upgrade-offer` and `upgrade-answer`; their payload is the local session description JSON.
- The listener processes added signaling documents and ignores signals whose `senderId` equals the current UID.
- The current client does not delete signaling documents after processing. Any cleanup must be designed separately and must not permit one participant to erase evidence needed by the other.

### 12.2 Call status and timestamps

Observed writes in this module:

- Create: `conversationId`, `callerId`, `calleeId`, `callerName`, `calleeName`, `participants`, `callType`, `status: "ringing"`, `createdAt`.
- Accept: `status: "accepted"`, `acceptedAt`, `updatedAt`.
- Reject: `status: "rejected"`, `updatedAt`.
- End/cancel/failure cleanup: `status: "ended"`, `updatedAt`.
- Video upgrade: `callType: "video"`, `updatedAt`.

The client uses a 20-second timeout for call document creation. If the original create resolves after timeout, it attempts to mark that newly created call as ended. This is a race/cleanup path that rules and emulator tests must cover.

### 12.3 Incoming-call listener and missed-call history

- Incoming and active calls are discovered by the query `calls` where `participants array-contains me.uid`.
- The client separately verifies that the current UID is either `callerId` or `calleeId` before handling the call.
- Incoming ringing calls are presented only to the recorded callee.
- Missed-call history uses a deterministic message ID: `call-{callId}-{role}`.
- The missed-call message fields observed are `senderId`, `senderName`, `text`, `callEvent`, `callAudienceUid`, `callDirection`, `callPeerName`, `callType`, `callStatus`, `callId`, and `createdAt`.
- The same batch updates the conversation's `lastMessage` and `lastMessageAt`.
- This path means the conversation-message rules must explicitly account for trusted call-event messages, while preventing a user from fabricating a missed-call event for another user or call. Consider moving missed-call event creation to a trusted backend rather than allowing clients to self-assert it.

### 12.4 Video-upgrade consent is a functional blocker

The current callee-side handler processes an `upgrade-offer` by setting the remote description, requesting camera access, adding a camera track, and returning an `upgrade-answer`. It does not display an accept/decline consent prompt before enabling the callee's camera.

This does not meet the project requirement that the other participant must explicitly accept or decline a voice-to-video switch, and that both interfaces switch only after acceptance. The implementation must be changed to:
1. Show a clear incoming video-upgrade request with Accept and Decline.
2. Do not request camera access or add a video track before acceptance.
3. On decline, send a distinct decline response and keep the voice call active.
4. On acceptance, acquire camera permission, negotiate, and switch both interfaces only after the accepted negotiation completes.
5. Handle timeout, camera denial, disconnect, duplicate requests, and simultaneous upgrade attempts without leaving either side in a false video state.

The current signaling-kind allowlist therefore needs an explicit, reviewed decline response kind (or a separately modelled upgrade-request document/state) before implementation. Do not silently treat an unanswered offer as acceptance.

### 12.5 TURN credential exposure

The source contains a Metered TURN credential URL with an API key in browser JavaScript. This key must be considered exposed. Do not copy it into audit documents, tests, issues, or new source files. Before production release:
- rotate/revoke the exposed key using the provider's supported controls;
- issue short-lived TURN credentials through a trusted backend after verifying the Firebase identity;
- return only time-limited ICE server credentials to the requesting authenticated user;
- apply quotas/abuse controls and avoid logging credential values;
- confirm the browser bundle no longer contains a provider master API key.

### 12.6 Other call-path observations and test requirements

- The caller starts push notification delivery after creating the call and before completing local media/offer setup. Push failure is handled as a warning, not as a call-create failure.
- The callee waits up to 25 seconds for the fixed `offer` document.
- The app listens to the parent call document for terminal states and acceptance.
- The current client marks a call ended when local acceptance setup fails; this must be checked against participant-only lifecycle permissions.
- Test duplicate incoming-call snapshots, late call creation after timeout, callee accept/reject races, end-during-ringing, end-during-acceptance, stale ringing calls, malformed signaling, duplicate ICE messages, late upgrade responses, and cleanup after either participant loses network.
- Verify the query's required composite index if the emulator or production Firestore reports an index requirement. Do not add an index based solely on assumption.

## 13. Updated implementation gate

The full inspected call path includes call documents, signaling, missed-call conversation events, push notification requests, TURN credential retrieval, and local WebRTC state. A secure implementation cannot be limited to adding a `calls` match block.

Before rules or application changes:
1. Reconcile the missed-call message schema with the conversation-message rules.
2. Decide whether missed-call events are written by a trusted backend.
3. Design explicit video-upgrade accept/decline signaling to satisfy the consent requirement.
4. Replace browser-exposed TURN master credentials with short-lived server-issued credentials and rotate the exposed key.
5. Include all observed call and signaling paths in isolated emulator tests.
6. Keep push delivery and WebRTC media transport as separately tested integrations; the Firebase Emulator Suite does not emulate either external service.

This remains a design/audit update only. No application code, Firestore rules, TURN provider settings, Worker configuration, Firebase data, emulator, or production service was changed or tested.


## 14. Follow-up TURN and notification architecture inspection

A further read-only inspection of the first 360 lines of `communication.js` confirms the current browser-side TURN flow:

- The browser directly requests the Metered TURN credentials endpoint over HTTPS.
- The request URL includes a provider API key embedded in the JavaScript source.
- The returned JSON is used directly as the `iceServers` array passed to `new RTCPeerConnection({ iceServers })`.
- This request is not mediated by the GBD notification Worker and does not show a Firebase ID token being sent to a GBD-owned credential service.
- The client checks only HTTP success and that the response is a non-empty array before using the configuration.

Security implications and required target design:

1. Treat the embedded Metered API key as compromised/exposed because it is shipped to every browser. The key value is deliberately not repeated in this document.
2. Do not simply move the same permanent key into another JavaScript file or public environment variable; that does not protect it.
3. Replace direct browser-to-provider master-key access with a GBD-controlled HTTPS endpoint. The endpoint must verify the Firebase ID token, derive the UID from the verified token (never trust a client-supplied UID), apply per-account/device rate limits and abuse controls, and request short-lived TURN credentials from the provider using a server-held secret.
4. Return only the short-lived ICE server configuration needed by the WebRTC client. Do not return the provider master key.
5. Keep secrets in protected server-side secret storage, never in Git, browser bundles, logs, or client-visible configuration.
6. Rotate/revoke the exposed provider key after the replacement service is ready, and confirm the deployed browser bundle no longer contains it.
7. Test credential issuance for signed-out users, invalid/expired tokens, disabled accounts, excessive requests, expired credentials, and valid active accounts.

### Notification Worker source boundary reaffirmed

The repository's existing `GBD-EXTERNAL-NOTIFICATION-WORKER-SOURCE-CHECK.md` confirms that the connected GitHub account exposes no Worker source or Wrangler configuration. The browser code confirms calls to `/public-key`, `/subscribe`, `/notify`, and `/notify-message`, but this does not establish how the Worker authenticates or authorizes those requests.

Therefore:
- Worker authentication, recipient authorization, KV key design, VAPID secret handling, cleanup, CORS, rate limiting, and production/test isolation remain unverified.
- Do not send test or production requests to the live Worker while source and a separate test environment are unavailable.
- The Worker source and non-secret binding names/configuration must be supplied from its repository or Cloudflare dashboard for a real audit. Secret values must remain redacted.

This section is an audit/design update only. No Metered request was made, no credential was rotated, no Worker endpoint was called, and no app, Firebase, Cloudflare, or production setting was changed.


## 15. Further call lifecycle and missed-call implementation findings

Read-only inspection of the remaining call handlers in communication.js confirms:

### 15.1 Call acceptance and signaling order

- Caller creates the parent call document with status: ringing before acquiring microphone/camera media and before TURN setup and offer publication.
- Caller writes the offer to the fixed signaling/offer document only after local media and peer connection setup.
- Callee can accept quickly; it waits up to 25 seconds for the offer document, then writes the fixed signaling/answer document and updates the parent call to accepted.
- The caller listens to the parent call document for acceptance/terminal status and to the signaling subcollection for answer/ICE/upgrade messages.
- The callee listens to the parent and signaling only after acceptance setup succeeds.
- If callee setup fails, the client attempts to mark the parent call ended and clears local UI.
- Caller setup failure attempts a best-effort parent update to ended; that write is not awaited in the catch path.
- Caller waits for the push request promise after offer publication. Push failure is caught and shown as a warning, but a slow Worker response can delay completion of the caller's setup handler.

Rules and tests must allow the correct participant transitions while rejecting unrelated users, stale clients, and terminal-state reopening. Consider server-authoritative call expiry/cleanup so abandoned ringing documents do not remain active indefinitely.

### 15.2 Incoming-call discovery

- A live listener queries the calls collection with participants array-contains me.uid.
- The client then checks callerId / calleeId against the signed-in UID.
- A callee receives the incoming UI only for a ringing call when no other call is active and local call setup is not busy.
- The client tracks pending incoming call IDs in an in-memory set and removes IDs on accepted/rejected or ended snapshots.
- The listener's client-side participant checks are not a security boundary. Firestore rules must ensure query results can only include calls for which the requester is an authorized participant.
- A calls collection rule must support this participant query; a rule that merely allows direct document reads is insufficient.

### 15.3 Missed-call events are currently client-authored

- Both caller and callee clients can attempt to create a missed-call message for their own role/audience.
- The deterministic message ID is call-{callId}-{role}; the client checks for an existing document before writing.
- The client writes the message and updates the conversation's lastMessage / lastMessageAt in one batch.
- The UI filters call-event messages by callAudienceUid, so each participant sees only their own missed-call event.
- The client checks the audience UID against its own UID, but a malicious client can forge these fields unless Firestore rules independently bind the message to the authenticated user and the referenced call.
- The caller and callee may race to write their own event; deterministic IDs reduce duplicates per role but do not make the event trusted.
- Recommended safer design: a trusted backend derives call outcome and participants from the call document and writes the two audience-specific events, or rules tightly validate the client-authored event against the call and conversation documents. Do not permit arbitrary clients to create arbitrary callEvent messages.

### 15.4 Call termination and missed-call semantics

- A call marked ended without acceptedAt is treated as missed by the listener, including calls that may have ended because of setup failure or caller cancellation.
- The client attempts to record missed-call history for up to 30 days after the call's creation timestamp; this is a client-side age check, not automatic server cleanup.
- The UI records a local-storage flag for missed-call alert display. This flag is per browser/device and is not authoritative delivery state.
- The current model does not clearly distinguish no-answer timeout, caller cancellation, setup failure, network loss, and explicit hang-up before acceptance. A reviewed terminal reason field (e.g. endReason) and server-authoritative timeout policy should be designed before implementation so missed-call history is accurate.

### 15.5 Additional emulator and integration cases

Add tests for:
- caller/callee query isolation and unauthorized query denial;
- offer arriving before or after callee starts waiting;
- caller media/TURN setup failure after call document creation;
- call-create timeout followed by late successful document creation;
- push Worker hanging or timing out after offer creation;
- callee setup failure and best-effort terminal update;
- caller cancellation before acceptance versus genuine no-answer;
- both clients attempting missed-call writes at the same time;
- forged callEvent, callAudienceUid, callId, callDirection, and mismatched conversation IDs;
- stale ringing calls and duplicate snapshots;
- ensuring a terminal call cannot return to ringing or accepted.

This is a source audit/design addition only. No rules or application code were changed; no emulator or live call was run.
