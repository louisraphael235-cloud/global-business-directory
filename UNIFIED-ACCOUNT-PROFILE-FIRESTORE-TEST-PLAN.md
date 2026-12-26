# Unified account and profile Firestore verification plan

**Branch:** `review/education-autocomplete-only`  
**Scope:** Review-only test plan for account registration, profile editing, privacy projections, and username changes.  
**Safety:** This plan does not change application code, Firestore rules, production data, or deployment settings.

## Why these flows must be tested together

The account page shares a profile transaction across email, Google, phone, sign-in repair, and session recovery. The member profile editor separately writes the private profile and derived profile views, then performs username changes as a follow-up. A single incompatible document shape or denied projection can make a user-facing Save or registration flow fail. Testing only the Save button is insufficient.

## A. Registration and account recovery

| ID | Scenario | Expected verification |
|---|---|---|
| REG-01 | New email account, step 1 | Auth account and pending private profile are created with the intended status and auth method. |
| REG-02 | Complete email registration | Registration details and default-private visibility persist; registration completion state is true. |
| REG-03 | New Google account | Shared profile transaction and pending registration state complete. |
| REG-04 | New phone account | Phone number, auth method, and pending registration state persist. |
| REG-05 | Existing email sign-in | Existing private profile is not accidentally overwritten; public projection remains consistent. |
| REG-06 | Existing Google/phone sign-in | Existing account data is preserved and missing-profile repair behaves as intended. |
| REG-07 | Session recovery with missing private document | Repair creates only the permitted documents and does not silently erase profile fields. |
| REG-08 | Username already taken | Transaction rejects safely and leaves no partial reservation or mismatched profile username. |
| REG-09 | Existing username unchanged | No unnecessary reservation/deletion occurs; account access succeeds. |

## B. Member profile save and privacy

| ID | Scenario | Expected verification |
|---|---|---|
| PROF-01 | Save display name and bio only | Private profile and intended public projection match the submitted values. |
| PROF-02 | Country and city: Public | Values appear only in permitted projections. |
| PROF-03 | Country and city: Friends | Values are available only to the intended friends audience. |
| PROF-04 | Country and city: Only me | Values remain private and are absent from public/friends projections. |
| PROF-05 | School and profession at all visibility levels | Each field follows its selected visibility without leaking private data. |
| PROF-06 | Date of birth and residential address | Sensitive fields remain private regardless of other visibility settings. |
| PROF-07 | Gender and extended profile details | Supported fields save and render without violating the authoritative schema. |
| PROF-08 | Empty value / field clearing | Clearing a field removes or empties it consistently in every intended projection. |
| PROF-09 | Custom details at minimum and maximum supported counts | Validation and persistence match the UI limits. |
| PROF-10 | Existing document with legacy fields | Merge/delete behavior preserves unrelated fields and removes only intended fields. |
| PROF-11 | One projection write is denied | UI reports failure accurately; atomic writes leave no partial state where a batch/transaction is used. |
| PROF-12 | Read-back after save | Success is shown only after the intended saved values and required projections are verified. |

## C. Username lifecycle

| ID | Scenario | Expected verification |
|---|---|---|
| USER-01 | Keep current username | No unnecessary writes or deletion. |
| USER-02 | Change to available username | New reservation and public profile username agree; old reservation is removed safely. |
| USER-03 | Change to a username owned by another user | Operation is rejected without changing either account. |
| USER-04 | Invalid format / boundary lengths | Client and server validation agree on allowed format and length. |
| USER-05 | Username write fails after profile save | UI clearly distinguishes profile-save success from username-change failure. |

## D. Required evidence before any client correction

1. Obtain the exact, verbatim live-production Firestore rules from the Firebase console or another authoritative source.
2. Store that source as a read-only review baseline; do not deploy or edit production rules.
3. Create an emulator-only rules copy from that exact baseline.
4. Encode the actual client write payloads from `account.html` and `member.html` in emulator tests.
5. Run the matrix above, recording allowed writes, denied writes, resulting documents, and any data leakage.
6. Only then make the smallest client-side correction on the review branch and rerun the full suite.
7. Browser-test registration, sign-in, profile save, privacy views, and username changes on the preview.
8. Present results and obtain explicit approval before any production deployment.

## Current limitations and checkpoint

- Static registration write-path audit: complete.
- Static member profile-save audit: complete.
- Unified verification matrix: prepared in this document.
- Nine existing isolated fixture tests: passed, but they do **not** prove compatibility with live production rules.
- Exact live-production rules baseline: not currently available in the repository or active source context; the authoritative verbatim rules are still required.
- Client code and Firestore rules: unchanged.
- Production: untouched.
