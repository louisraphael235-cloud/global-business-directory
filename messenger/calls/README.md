# Call controller extraction

## Scope

This module is the first isolated layer of the call rebuild. It defines the local call lifecycle and a single-use cleanup registry. It deliberately does not connect to Firestore, request camera/microphone access, or change the existing Messages UI yet.

## Firestore compatibility

The local states map to the existing deployed call contract:
- `ringing`: a call document has been created and is waiting.
- `connecting`: a participant has accepted and media/signaling negotiation is underway.
- `connected`: the peer connection is established.
- `ending` / `ended`: the local session is shutting down / complete.
- `failed`: setup or transport failed and cleanup is required.

The Firestore document continues to use only the existing statuses and fields accepted by the supplied rules. Local-only states such as `connecting` and `failed` must never be written as Firestore status values.

## Cleanup contract

Every acquired stream, peer connection, timer, and Firestore listener must register a cleanup callback immediately after creation. Cleanup executes once in reverse acquisition order and continues even if one release operation throws.

## Next integration work

1. Build the Firestore call gateway using the exact existing call and signaling document shapes.
2. Build the WebRTC controller around injected media/peer-connection dependencies.
3. Connect the controller to the existing call overlay buttons and incoming-call subscription.
4. Add deterministic gateway/RTC tests before switching any live page code.
5. Secure the existing TURN credential through the existing worker before production call traffic uses it.

No deployed Firestore Rules, live hosting files, existing call records, or paid services were changed.


## Firestore gateway added

`repository.mjs` now validates call creation, participant-scoped call watching, status transitions, video upgrade, and signaling writes against the deployed call schema. The gateway uses the exact allowed Firestore call fields and signaling kinds. Unit tests cover call creation, recipient-only acceptance, stable offer/answer documents, and participant checks.

This gateway is not yet wired into `messages.html`; the existing call page remains unchanged until the WebRTC controller can be migrated and tested as a whole.


## WebRTC session controller added

`session.mjs` now owns the injectable browser media and peer-connection lifecycle. It creates outgoing offers, accepts incoming calls, exchanges offer/answer/ICE signals, queues ICE candidates until a remote description is ready, exposes microphone/camera controls, supports camera switching and voice-to-video upgrade, and releases media tracks, peer connections, and listeners on end or setup failure.

The controller is dependency-injected so automated tests can use fake media devices and a fake peer connection. It is not yet connected to the production Messages page. Device behavior, real two-account signaling, mobile browser compatibility, TURN credential protection, and speaker-output routing still require integration and device testing.
