# GBD secure account-access function

This folder contains the server-side account access function for Global Business Directory.

## Function

- `setMemberAccess` is a callable HTTPS function in `europe-west1`.
- It requires a signed-in caller whose Firebase UID matches the designated GBD administrator UID.
- It refuses to change the administrator's own account.
- It updates Firebase Authentication's `disabled` flag and then records the matching `accountControls/{uid}` status.
- If the Firestore status write fails, it attempts to restore the exact previous Authentication disabled state.
- After a successful disable, it attempts to revoke refresh tokens. Revocation failure is logged and does not undo the already-saved disabled state.

## Required companion changes

The matching Admin → Account Management page must call `setMemberAccess` through the Firebase Functions client SDK. It must not write `accountControls` directly from the browser.

The page also reads `accountControls` to display current statuses. Firestore rules must allow the designated administrator to read the records while denying client-side creates, updates, and deletes. The callable function uses the Admin SDK and is not restricted by Firestore client rules.

**Important:** disabling Firebase Authentication and revoking refresh tokens are not a substitute for Firestore rules. Protected data rules must also reject disabled accounts. The rules must preserve legitimate public reads and authorized member access.

## Before deployment

1. Confirm the Firebase project is on the Blaze (pay-as-you-go) plan. Cloud Functions deployment generally requires Blaze billing.
2. Confirm the hard-coded administrator UID is the intended private owner account.
3. Review the current Firestore rules against `docs/firestore-security-review-checklist.md`; do not publish a replacement until the complete rules source has been audited and tested.
4. Install Firebase CLI and authenticate as the project owner.
5. From the repository root, run `npm --prefix functions install`.
6. Run `npm --prefix functions run lint`.
7. Test the callable with the Firebase Emulator Suite and a non-production test account.
8. Deploy only after explicit approval with `firebase deploy --only functions:setMemberAccess`.

Do not deploy this function until the matching Firestore rules and admin UI integration have been reviewed. No deployment is performed by this code change.

## Not included

This function does not delete accounts, erase or anonymize content, or process account-deletion requests. Those operations need a separate reviewed workflow to preserve posts, messages, reviews, and business records safely.
