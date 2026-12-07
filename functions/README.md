# GBD secure account-access function

This folder contains the server-side account access function for Global Business Directory.

## Function

- `setMemberAccess` is a callable HTTPS function in `europe-west1`.
- It requires a signed-in caller whose Firebase UID matches the designated GBD administrator UID.
- It refuses to change the administrator's own account.
- It updates Firebase Authentication's `disabled` flag and then records the matching `accountControls/{uid}` status.
- If the Firestore status write fails, it attempts to roll back the Authentication change and logs rollback failures for operator attention.

## Before deployment

1. Confirm the Firebase project is on the Blaze (pay-as-you-go) plan. Cloud Functions deployment generally requires Blaze billing.
2. Review the hard-coded administrator UID against the intended private owner account.
3. Install Firebase CLI and authenticate as the project owner.
4. From the repository root, run `npm --prefix functions install`.
5. Run `npm --prefix functions run lint`.
6. Deploy only after explicit approval with `firebase deploy --only functions:setMemberAccess`.

Do not deploy this function until the matching Firestore rules and admin UI integration have been reviewed. The current browser account-management page still writes accountControls directly; it must be changed to call this function before this backend can take over that workflow.

## Not included

This function does not delete accounts, erase or anonymize content, or process account-deletion requests. Those operations need a separate reviewed workflow to preserve posts, messages, reviews, and business records safely.
