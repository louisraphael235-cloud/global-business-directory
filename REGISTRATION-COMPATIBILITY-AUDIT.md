# Registration compatibility audit — review branch

**Branch:** `review/education-autocomplete-only`  
**Scope:** Static inspection of `account.html` only.  
**Safety:** No source code, Firebase rules, production data, or deployed service was changed.

## Confirmed write paths

### 1. Shared profile transaction

`saveUserProfile(user, displayName, extra, newUserExtra)` runs a Firestore transaction that reads:

- `users/{uid}`
- `publicProfiles/{uid}`
- candidate `usernames/{handle}` documents

It may write:

- a username reservation with `userId`, `username`, and `createdAt: serverTimestamp()`;
- the private user document with `uid`, `email`, `displayName`, caller-provided `extra`, and `updatedAt`; for a new document it additionally writes `status: "active"`, `createdAt`, and caller-provided `newUserExtra`;
- the public profile with `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `bio`, four delete-field operations (`address`, `residentialAddress`, `dateOfBirth`, `school`), and `updatedAt`.

The same helper is used by email sign-up, email sign-in, Google sign-in, phone sign-in, and session recovery. Therefore a rejection in this helper can affect multiple entry paths.

### 2. Email registration

The first transaction marks a new account pending with `authMethod: "email"` and `registrationCompleted: false`.

The completion transaction adds a `registrationDetails` object containing date of birth, primary/secondary school, university, profession, professional qualification, country, city, and residential address. It also writes `profileVisibility` for age, education, profession, and location fields, with each value currently set to the literal `"private"`, and sets `registrationCompleted: true`.

### 3. Google registration

The Google path calls the shared helper with `authMethod: "google"` and a new-user pending marker. New users then enter the federated registration flow.

### 4. Phone registration

The phone path calls the shared helper with `phoneNumber`, `authMethod: "phone"`, and a new-user pending marker. New users then enter the federated registration flow.

### 5. Recovery path

The account-page session recovery path can call the same helper for Google and phone users when the private user document does not exist. It also writes the pending marker.

## Compatibility risks confirmed by static inspection

These are client payload facts, not claims that a particular live rule will reject them:

1. The helper always attempts a public-profile write even when the private user document already exists.
2. The public-profile write includes `deleteField()` operations for four fields, regardless of whether those fields exist.
3. The new-user private document includes `status` and `createdAt` plus caller-specific fields. The exact allowed create keys must be checked against the verbatim live rules.
4. Email registration writes nested `registrationDetails`, `profileVisibility`, and `registrationCompleted`. The exact live update allowlist and field validators must be checked.
5. Google and phone registration write `authMethod`, `phoneNumber` (phone only), and `registrationCompleted`; these must be checked against both create and update rules.
6. Username reservation and public-profile username are written in the same transaction. The live username rule's `getAfter()` requirements and timestamp expectations must be tested against this exact transaction.
7. The transaction uses server timestamps. Rules that require `request.time` may accept these only if the field comparisons and write shape match exactly; this must be tested, not assumed.
8. Because ordinary email sign-in also calls this helper after authentication, sign-in can depend on write permission to `publicProfiles/{uid}` and, when a username is missing, `usernames/{handle}`. A profile-projection permission problem can therefore surface as an account-entry failure, not just a profile-edit failure.
9. The helper returns the pre-transaction user snapshot state and data to the caller; the subsequent login flow uses that result to decide whether onboarding is pending. It does not independently verify the post-transaction public profile or username reservation.
10. The phone and Google paths share the same public-profile write behavior. A denial there can affect both providers even when their private-user write payloads differ.

## Safe correction sequence after exact live rules are available

1. Preserve the verbatim live rules as a read-only baseline in the review branch.
2. Derive a separate emulator-only rules file from that baseline; do not edit or deploy production rules.
3. Add emulator tests for the exact transaction write shapes: new email account, completed email registration, Google pending account, phone pending account, existing-account sign-in repair, username collision, and legacy profile with existing fields.
4. Add a regression test proving ordinary sign-in does not fail solely because an unnecessary projection write is denied; decide whether to change the helper's behavior only after checking the intended public-profile synchronization contract.
5. Correct the client payloads to match the live rules' actual schema, preserving the existing security policy unless the user separately approves a rules change.
6. Run the complete emulator suite and browser registration checks on the review branch.
7. Present the preview and test evidence for approval. Do not deploy production without explicit approval.

## Current checkpoint

- Static registration write-path inspection: complete.
- Shared helper cross-check across email, Google, phone, and recovery paths: complete.
- Exact live-rules compatibility verdict: blocked pending verbatim rules.
- Client code changes: intentionally not made; changing payload keys without the authoritative rules could break registration further.
- Production: untouched.
