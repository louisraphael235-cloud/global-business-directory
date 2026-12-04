# Account deletion implementation plan

Status: preparation only. This document does not change the live website, Firebase project, user records, or billing.

## Agreed member experience

- Keep the existing Sign out behavior.
- Add a clearly separated Delete account action in normal member Settings only after the secure backend is deployed and tested.
- Require a fresh sign-in (recent authentication), a clear irreversible-action confirmation, and an explicit final confirmation.
- On completion, revoke access by deleting the Firebase Authentication user and remove private account/profile data.
- Preserve shared/public content and media: posts, comments, community posts, business listings, reviews, pictures, and chat/message history.
- Replace visible identity references with a neutral label such as “Deleted Account”. Do not expose the former email, phone number, profile photo, or account identifier in public/shared content.
- Keep conversations available to the remaining participants. Do not delete the departing member's messages or the other participants' messages.
- Keep support case history for administration but anonymize the reporter's identity/contact details. Preserve appropriate case subject, message, status, and admin response history after removing personal identifiers.
- Keep private admin activity logs. Do not add account-deletion controls to the public site or alter the admin dashboard as part of this work.

## Data handling map

| Data | Required handling |
|---|---|
| Firebase Authentication user | Permanently delete after all required cleanup/anonymization succeeds |
| `users/{uid}`, `publicProfiles/{uid}` | Delete private profile, settings, and public profile records |
| `usernames/{username}` | Release the username mapping |
| `posts`, post comments, reposts | Preserve content and media; replace author identity with “Deleted Account”; remove UID/photo/email references |
| `communityPosts` | Preserve content and media; anonymize author references |
| `businesses` | Preserve listings and Cloudinary photos; remove active owner linkage and show neutral former-owner identity where the UI displays one; keep listing available |
| `conversations` and message subcollections | Preserve conversation and all messages; anonymize sender/participant identity; remove deleted UID from active participant authorization while retaining access for remaining participants |
| `reviews` | Preserve rating and review text; anonymize reviewer identity |
| `follows` | Remove follow relationships involving the deleted UID |
| `supportReports`, `communityReports` | Preserve appropriate case records; anonymize reporter identity and scrub personal identifiers from contact/history fields |
| `adminActivity` | Preserve private administrative audit records; do not expose them publicly |
| Cloudinary assets | Keep shared images; do not delete assets used by retained posts, businesses, or conversations |

## Required implementation safeguards

1. Use a trusted Firebase backend (Cloud Functions with the Admin SDK or an equivalent secured server), never client-side code with elevated privileges.
2. Verify the caller's identity and recent authentication before starting deletion.
3. Create an idempotent deletion job with a recorded status. Process large collections in bounded batches and safely resume after a failure.
4. Anonymize every retained shared record before deleting the Auth user. Do not remove conversation history or shared media.
5. Remove private profile records, username mapping, and follow edges. Scrub email, phone, avatar URL, and raw UID from any retained public/shared document where those fields are not required.
6. Update and test Firestore security rules so a deleted member cannot regain access, while remaining conversation participants and administrators retain their appropriate access.
7. Delete the Firebase Authentication user only after all required data handling has completed successfully. If a step fails, keep a recoverable job state and do not report success.
8. Add an admin-only audit event for the deletion operation without retaining unnecessary personal data.
9. Test with disposable accounts covering posts, comments, community content, business listings, reviews, support reports, follows, multi-party conversations, and media. Confirm all shared content remains visible and no private identifiers leak.
10. Add the Settings button and user-facing confirmation only after the backend and rules pass the tests.

## Billing and deployment gate

The current project is on Firebase Spark. Cloud Functions deployment may require upgrading to Blaze and enabling billing. Do not upgrade the plan, add a payment method, deploy billable services, or incur charges without the owner's separate explicit approval. Until that decision is made, keep the Delete account action unpublished and leave the existing Sign out feature unchanged.
