# GBD Firestore focused schema findings — Stage 2.1

**Branch:** `gbd-isolated-firebase-dec13`  
**Status:** source-confirmed schema notes; no rules, data or deployments changed.

## Confirmed write contracts

### Business reviews — `reviews/{businessId}_{uid}`
The member review form uses a deterministic document ID composed of the business ID and signed-in UID. It writes:
- `businessId`, `businessName`
- `userId`, `reviewerId` (both set to auth.uid)
- `reviewerName`
- `rating` (numeric, 1–5)
- `comment` (trimmed, 10–1,000 characters)
- `status: "pending"`
- `createdAt`

The public business page queries only `businessId == current business` and `status == "approved"`. The admin review page queries `status == "pending"` and changes the review status to approved/rejected (the exact update handler must be checked alongside the rest of the admin file before rules are finalized). A deterministic ID can prevent duplicate reviews only if rules also require the path ID to match the business ID and auth.uid; a client-chosen document ID alone is not a security control.

### Support account-deletion request — `supportReports/{id}`
The Settings flow creates a support report with:
- `category: "Account or sign-in problem"`
- `subject: "Account deletion request"`
- `message` explaining the request and preservation expectation
- `contactEmail` from the signed-in Firebase user
- `reporterUid` set to auth.uid
- `relatedBusiness: ""`
- `createdAt`
- `status: "New"`

The member client should be allowed to create only a constrained request whose reporterUid equals auth.uid and whose initial status is exactly New. Members must not be allowed to read all support reports, alter status, add admin replies, or impersonate another reporter. Admin review access must be protected by a trusted isolated-project admin authorization mechanism.

### Community report review
A report creator writes `postId`, `postOwnerId`, `reporterId`, `reporterName`, `reason`, `status: "pending"` and `createdAt`. The admin moderation page changes `status` to one of pending/reviewing/resolved/dismissed and writes `reviewedAt` and `reviewedBy`. Rules must prevent a reporter from setting or changing those moderation fields and must ensure reviewedBy equals the authenticated trusted admin.

### Member block list
The communication module updates only the signed-in member's `users/{uid}.blockedUsers` array using arrayUnion/arrayRemove for the peer UID. Rules must allow the owner to update this field without permitting edits to privileged user fields or arbitrary changes to another user's record. The current client uses a single array; size and concurrency limits still need a scale decision.

## Rules authoring remains blocked by

1. The admin UID constants in admin pages still refer to the production administrator identity. No assumption is made that this identity is valid or authorized in the isolated Firebase project.
2. The full admin review handlers for review moderation and support-report replies need to be read in full before the exact allowed field diffs are specified.
3. Message schemas are broader than the sample messages inspected; media, saved state, receipts, edit/delete-for-everyone, and call-event messages need one field-level inventory.
4. Business owner updates, photo arrays, owner transfer, pending/rejected state and verification request creation need a field-by-field matrix.
5. The app uses Cloudinary uploads; Firestore rules alone cannot validate who uploaded an asset or enforce upload type/size.
6. No Firestore Emulator tests, browser tests, or live isolated-project authorization tests have been run.

## Explicit safety boundary

This document is an audit note only. Do not paste it into Firebase Console. No Firestore rules were created or deployed. No production resource, user data, Storage object or Cloudflare deployment was changed.
