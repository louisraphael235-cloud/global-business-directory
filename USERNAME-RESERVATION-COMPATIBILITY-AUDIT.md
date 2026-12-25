# Username reservation and profile synchronization audit

**Branch:** `review/education-autocomplete-only`  
**Files inspected:** `account.html`, `member.html`  
**Scope:** Static source inspection only.  
**Safety:** No application source, Firestore rules, production data, or deployment was changed.

## 1. Account registration and sign-in helper

`saveUserProfile()` reads the private user document and public profile document in a transaction. If the public profile has no username, it checks candidate `usernames/{handle}` documents until it finds a missing handle, then creates that reservation and merges the private user and public profile documents in the same transaction.

Confirmed reservation shape:

- `userId`
- `username`
- `createdAt: serverTimestamp()`

Confirmed public-profile fields written by this helper include `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `bio`, deletion operations for legacy address/date-of-birth/school fields, and `updatedAt`.

**Gap:** If `publicProfiles/{uid}` already contains a username, the helper trusts that value. It does not read the matching `usernames/{handle}` document to confirm that the reservation exists and belongs to the same UID.

## 2. Member initialization helper

`ensureMemberUsername()` reads `publicProfiles/{uid}`. If it already contains a username, it returns immediately without checking the matching reservation.

If there is no username, it checks up to 31 candidate handles in the same transaction, chooses the first missing reservation, creates it, and merges the public profile. The public-profile merge includes `photos` (up to ten URLs), in addition to identity, photo, bio, legacy-field deletion, and timestamp fields.

**Risks:**

- An existing public username with a missing reservation remains unrepaired.
- An existing public username whose reservation belongs to another UID is not detected by this helper.
- The helper's public-profile write has a different field set from the account helper. Rules must permit the intended exact payload.
- The 31 candidate document reads are inside one transaction. This is within normal Firestore transaction read limits, but contention and retries still need testing.

## 3. Username change transaction

`changeMemberUsername()` validates the new handle against `^[a-z0-9][a-z0-9_]{2,19}$`. It reads the public profile, new reservation, and (when changing from a previous handle) old reservation.

It rejects a new reservation owned by another UID, rejects an old reservation owned by another UID, and requires the public profile to exist. It then creates the new reservation if absent, updates the public profile username, and deletes the old reservation if it exists and the handle changed. These writes occur in one transaction.

**Risks:**

- The rules must authorize owner-bound deletion of the old username reservation, not just creation and update.
- If the new reservation already exists and belongs to the same UID, the transaction reuses it rather than rewriting it.
- If the public profile's previous username has no reservation document, the transaction can still change the public profile and create a new reservation.
- A failed username transaction is separate from the profile-details save that calls it; profile details may already be saved even when username change fails. The UI must continue to report these outcomes separately.

## 4. Cross-workflow consistency risks

The three workflows do not currently enforce the same reservation-integrity check:

| Scenario | Account helper | Member initialization | Username change |
|---|---|---|---|
| Public username exists | Trusts it | Trusts it | Reads it as current profile state |
| Matching reservation missing | Not repaired | Not repaired | Can still change to a new handle |
| Reservation belongs to another UID | Not checked when existing username is trusted | Not checked when existing username is trusted | Explicitly rejected for the selected new/old reservation |
| Create new reservation | Yes | Yes | Yes, if target handle is not already reserved |
| Delete old reservation | No | No | Yes |
| Writes public profile | Yes | Yes | Yes |

The current client code does not provide a single shared username-integrity operation across registration, initialization, and username changes.

## 5. Required emulator tests against the verbatim live rules

1. New account creates both the private profile and username reservation.
2. Two simultaneous accounts attempt the same candidate username; only one succeeds.
3. Existing public profile has a username and matching reservation owned by the same UID.
4. Existing public profile has a username but no reservation.
5. Existing public profile has a username whose reservation belongs to another UID.
6. New handle is already reserved by another UID.
7. New handle is already reserved by the same UID.
8. Old reservation exists and belongs to the current UID; change succeeds and removes old reservation.
9. Old reservation belongs to a different UID; change is rejected without changing the public profile.
10. Old reservation is missing; change behavior is explicitly verified.
11. Public-profile update is denied; reservation create/delete must not partially commit.
12. Username reservation deletion is denied; the complete transaction must fail without partial changes.
13. Existing legacy public profile receives the initialization merge, including its exact field set and delete-field operations.
14. Ordinary sign-in with an existing public username but missing reservation does not become unusable.

## 6. Safe correction direction — not implemented

After the exact production rules are available, consider one shared username-reservation integrity helper that verifies both directions:

- A public profile's username reservation exists and has `userId == uid`.
- A reservation's username matches its document ID and its user ID is valid.
- Username changes preserve atomicity across the new reservation, public profile update, and old reservation deletion.

Do not loosen production rules or change client behavior based on this static audit alone. The intended policy for repairing orphaned reservations must be decided and tested first.

## Checkpoint

- Account username creation path: inspected.
- Member initialization username path: inspected.
- Username change and old-reservation deletion path: inspected.
- Exact allow/deny compatibility: blocked pending the verbatim live-production Firestore rules.
- Emulator tests against live rules: not yet run.
- App source and production: unchanged.
