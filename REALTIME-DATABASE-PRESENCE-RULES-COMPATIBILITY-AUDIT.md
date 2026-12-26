# GBD Realtime Database Presence Rules Compatibility Audit

**Scope:** source-only audit of the repository's Realtime Database rules and the presence client on `rebuild/gbd-clean-start`.
**Safety:** review documentation only. No deployed rules, application code, or Firebase configuration was changed.
**Important:** this is the repository's `database.rules.json`, not proof that the same rules are currently deployed in Firebase.

## 1. Files inspected

- `firebase.json`: configures Realtime Database rules source as `database.rules.json`.
- `database.rules.json`: contains the current repository rule definitions.
- `presence.js`: reads and writes presence and per-user online-status preferences.
- `settings.html`: exposes the "Show my online status" preference and calls the presence helper.

## 2. Confirmed client data contract

### `presenceSettings/{uid}`

Client writes exactly:
```json
{ "showOnlineStatus": true }
```
or
```json
{ "showOnlineStatus": false }
```

The setting is read by its owner in `watchOnlineStatusPreference` and by the owner's presence publisher in `startPresence`. Missing setting defaults to visible.

### `presence/{uid}/connections/{connectionId}`

For each active browser connection, the client creates a pushed child with:
```json
{ "state": "online", "lastChanged": "<Realtime Database server timestamp>" }
```

It registers `onDisconnect(connectionRef).remove()`, removes the connection when hidden/disabled/stopped, and refreshes presence at a 30-second interval. The client also reads another member's connection collection to decide whether that member appears online.

## 3. Current repository rules

The repository rules currently grant:
- `presence/{uid}`: any authenticated user may read; only the matching UID may write.
- `presenceSettings/{uid}`: only the matching authenticated UID may read or write.
- Root read/write denied by default.

## 4. Security and compatibility findings

### RTDB-01 — Presence read is broader than the client needs
**Severity: High privacy concern.**

The current rule `.read: auth != null` at `presence/{uid}` lets every signed-in user read the entire subtree for every member UID, including connection IDs and all child fields. The client only needs to know whether at least one connection exists to display a green dot. This broad read can expose connection metadata and makes future child data readable by all authenticated users.

**Required design decision:** either accept that all authenticated members can see online/offline status and expose only a minimal boolean/heartbeat representation, or move online-status visibility to a server-controlled projection that respects each member's preference. RTDB rules cannot filter returned child fields; a parent read grants the entire subtree.

### RTDB-02 — Owner write rule has no shape or state validation
**Severity: Medium.**

The owner-only `.write` permits the owner to create, update, or delete arbitrary data anywhere beneath `presence/{uid}`. It does not constrain connection child keys, fields, state value, timestamp type, or number of active connections.

**Required tests:** owner can create the exact connection record; owner cannot write another UID; reject extra fields, wrong state, malformed timestamp, and unexpected paths once the schema is finalized.

### RTDB-03 — Presence preference schema is not validated
**Severity: Medium.**

The owner-only rule permits arbitrary objects at `presenceSettings/{uid}`, while the app expects exactly one boolean field: `showOnlineStatus`.

**Required tests:** owner can set true/false; reject string/number values, extra keys, and writes to another member's settings.

### RTDB-04 — Visibility preference is not enforced by the read rule
**Severity: High privacy concern.**

The presence read rule does not check `presenceSettings/{uid}/showOnlineStatus`. When a member disables their online status, their own client stops publishing new connections and clears its current connection, but the database rule itself does not prevent that member (or another authorized owner process) from writing a connection. It also does not guarantee stale connection data is hidden from readers.

**Required design decision:** define whether the privacy preference is merely a client behavior or a security guarantee. If it is a guarantee, presence publication and visibility should be enforced by trusted server logic or a data model whose readable projection is controlled by the preference.

### RTDB-05 — Client uses multi-device connection children
**Severity: Compatibility requirement.**

The app uses push IDs beneath `presence/{uid}/connections`, not a single fixed presence record. Rules and tests must preserve multiple simultaneous sessions and allow an owner to remove only their own connection children. `onDisconnect().remove()` must be covered in emulator validation.

## 5. Recommended emulator test matrix

| Test | Expected result |
|---|---|
| Unauthenticated read of any presence | Denied |
| Authenticated member reads presence subtree | Current rules allow; privacy decision required |
| Owner creates own connection with exact client payload | Allowed |
| Member A writes under Member B presence | Denied |
| Owner removes own connection | Allowed |
| Member A removes Member B connection | Denied |
| Owner writes extra connection fields | Current rules allow; should be denied after schema hardening |
| Owner sets own preference true or false | Allowed |
| Member A reads Member B preference | Denied |
| Member A writes Member B preference | Denied |
| Owner writes non-boolean preference | Current rules allow; should be denied after schema hardening |
| Disabled preference with existing connection | Must be tested after privacy semantics are chosen |
| Two devices create two connection IDs | Both should coexist |
| Disconnect cleanup removes only that connection | Allowed |

## 6. Recommended next steps

1. Confirm the intended audience for online status: all signed-in users, friends/followers only, or nobody when disabled.
2. Decide whether disabling status is a UI preference or a strict privacy guarantee.
3. Design minimal validated RTDB schemas and tests without changing deployed rules.
4. Obtain/export the exact currently deployed Realtime Database rules before claiming production compatibility.
5. Run the RTDB emulator suite separately from Firestore tests.

## 7. Scope boundary

This audit does not validate Firestore rules, the deployed Firebase RTDB rules, or the behavior of production clients. It does not deploy or propose a production-ready replacement rules file.