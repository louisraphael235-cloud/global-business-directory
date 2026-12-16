# Firestore security review checklist — GBD

This checklist is a review aid, not a replacement rules file. Do not publish rules from this document.

## Account access control

- [ ] Only the designated administrator can read the full `accountControls` collection from the browser-based Admin → Account Management page.
- [ ] No browser client, including the administrator page, can create, update, or delete `accountControls` documents directly. The callable Cloud Function uses the Firebase Admin SDK and bypasses Firestore client rules.
- [ ] A member can never read another member's private account-control document unless a specific feature requires it.
- [ ] Every protected member-owned read and write checks that the signed-in account is active. A missing control document may represent an existing active account; if a control document exists, explicitly allow only the intended active state and reject disabled or malformed states.
- [ ] Admin access is checked by the exact designated administrator UID and does not depend on a client-supplied role field.
- [ ] The administrator's own account cannot be disabled by the callable function.

## Existing GBD data that must keep working

Review each collection and its query patterns before changing rules:

- [ ] `users` and `publicProfiles`: owner-only private profile changes; intended public profile reads remain available.
- [ ] `posts`, post comments and reposts: preserve intended public feed reads and owner-only creation/edit/deletion; prevent forged author IDs.
- [ ] `communityPosts`: preserve published archive reads and owner-only changes; account for status and ordering queries.
- [ ] `messages` and conversation subcollections: only conversation participants can read/write; prevent participant spoofing and unauthorized membership changes.
- [ ] `notifications`: users can read/update only their own notifications; prevent creating notifications for arbitrary users.
- [ ] `businesses`, reviews and verification requests: preserve public listing reads where intended; restrict owner changes and admin moderation.
- [ ] `communityReports` and `supportReports`: members may submit valid reports for themselves; only the designated administrator may read and process the private queue.
- [ ] `accountControls`: admin read only from the browser; all client writes denied.
- [ ] Catch-all deny rule remains last and denies everything not explicitly allowed.

## Important implementation notes

1. Firestore rules are not filters. Each query must be provably allowed by its rule; test the actual query shapes used by the pages.
2. Firebase Admin SDK calls in Cloud Functions bypass Firestore Security Rules. The callable function must therefore perform its own authentication and authorization checks.
3. Disabling a Firebase Authentication user and revoking refresh tokens are separate from Firestore authorization. Rules must also reject disabled accounts on protected data paths.
4. The account-management page currently reads `accountControls` to display statuses. If rules deny that read, the page will fail to load until a secure admin-read rule is added.
5. The in-app account-deletion request writes a `supportReports` document. Validate reporter UID, subject/category, allowed fields, and initial status; members must not be able to read or edit the private queue.
6. Do not deploy a replacement ruleset until all current rules have been compared line-by-line, every affected page/query is covered, and emulator tests pass.

## Current status

- The complete rules source must be reviewed against this checklist before finalizing a replacement.
- No rules file is included in this repository branch.
- No rules have been published or deployed by this work.
