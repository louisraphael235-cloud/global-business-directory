# GBD admin operations and authorization audit — Stage 2.5

**Branch:** `gbd-isolated-firebase-dec13`  
**Commit scope:** audit documentation only. No application code, Firebase rules, indexes, records, or deployment changed.

## Critical authorization finding

The admin pages and shared `admin/admin-guard.js` currently gate the interface by comparing the signed-in user's UID against a hard-coded `ADMIN_UID`. This is only a client-side UI check. It does not itself protect Firestore data. The same UID literal appears in admin login/guard and related app verification UI. Firestore rules must independently authorize administrator operations using a trusted server-issued custom claim (recommended), or another carefully controlled server-side authorization mechanism. Never grant admin by a client-writable profile field or by trusting an email/UID supplied in a write.

The existing production UID must not be copied as the isolated project's administrator authorization without confirming the intended isolated admin account and setting its trusted claim through a secure administrative process.

## Admin operation inventory

### Business listing review — `businesses/{businessId}`
- Admin review queries documents with `status == "pending"`.
- Approval/rejection writes `status` to `approved` or `rejected`, plus `updatedAt` (and activity log).
- Owners must not write status or moderation fields.
- Rule must bind ownerId to auth.uid on create and keep ownerId immutable.
- Public business reads must be limited to approved listings, while owners and trusted admins need the appropriate private access. Query shape must be tested; rules are not query filters.

### Business verification — `businesses/{businessId}`
- Admin query: `verificationStatus == "pending"`.
- Decision writes `verified` boolean, `verificationStatus` approved/rejected, `verificationReviewedAt`, `updatedAt`.
- Owner cannot self-verify or alter verification state.
- This is separate from the listing's `status`.

### Customer reviews — `reviews/{reviewId}`
- Admin queries `status == "pending"`.
- Decision writes only `status` approved/rejected in current handler.
- Public query filters approved reviews by businessId.
- Reviewer cannot approve or reject their own review.
- Review document identity and immutable reviewer/business ownership must be enforced.

### Support reports — `supportReports/{reportId}`
- Member creates support/account-closure requests. Current account deletion request includes category, subject, message, contactEmail, reporterUid, relatedBusiness, createdAt, status.
- Admin reads all reports; can update status, adminNote, updatedAt, append replyHistory; may disable website access by writing `accountControls/{uid}`.
- Reply email is sent through EmailJS, then replyHistory is appended. Firestore rules cannot authorize or verify the external email delivery.
- Account closure request does not delete Firebase Auth. The UI explicitly says final Auth deletion is a separate step.
- Member must not read all reports or write adminNote/replyHistory/status after creation.
- `replyHistory` entries should be append-only and bounded, or moved to a dedicated subcollection to avoid unbounded document growth.

### Community moderation — `communityReports/{reportId}`
- Admin reads reports and updates `status` to pending/reviewing/resolved/dismissed, plus reviewedAt/reviewedBy.
- Reporter creates report; cannot set moderation outcome.
- Admin UI currently reads the whole collection; trusted admin-only access required.

### Account access controls — `accountControls/{uid}`
- Admin member-management writes uid, status active/disabled, reason, disabledAt, disabledBy, updatedAt.
- Support deletion workflow also sets status disabled, reason, disabledAt, disabledBy, updatedAt.
- Only trusted admin may write. A member should only be allowed to read their own minimum access state if app guards require it; no member writes.
- The rule must not allow a user to reactivate themselves or change another user's status.

### Admin activity — `adminActivity/{id}`
- Admin clients append action, details, adminEmail, adminUid, createdAt and read activity history.
- Restrict both reads and writes to trusted admin claims. Validate adminUid equals auth.uid; avoid trusting adminEmail as proof.
- Activity logging currently catches and suppresses write failures; do not treat successful admin actions as audited unless the log write succeeds or the system clearly records logging failure.

### Directory categories — `directoryCategories/{id}`
- Admin creates name, description, createdAt, updatedAt; edits name/description/updatedAt; deletes.
- No public category read path was found in the audited settings handler; confirm public consumer before deciding read access.

### Site announcements — `siteAnnouncements/{id}`
- Admin creates title, message, status (draft/published), createdAt, updatedAt, createdBy (admin email).
- Admin changes status and updatedAt or deletes.
- If public pages consume published announcements, public read should be constrained to published documents only. createdBy email is metadata, not authorization.

## Important implementation concerns
- Current admin pages rely on client-side UID checks. Security rules must not copy that pattern.
- The community admin UI and review UI query whole report collections; these must be admin-only, not public.
- Support replyHistory is an array in one document and may grow without bound.
- Business approval, business verification and review moderation are distinct transitions and must have separate field allowlists.
- Account disablement is a website access-control record, not Firebase Authentication account deletion.
- Current business and public-profile field-name drift remains a migration/compatibility blocker.
- Existing client-side status labels and form validation are not security controls.

## Rules readiness decision

A complete production-quality Firestore ruleset is not safe to author/deploy yet. Before authoring final rules:
1. Confirm the administrator account for the isolated Firebase project and establish a trusted custom claim.
2. Decide whether chat wallpaper is shared or per-user.
3. Resolve legacy/current field-name drift and determine whether existing sample documents need a migration.
4. Finish the remaining messaging `reports` collection schema and verify all client write paths.
5. Confirm public read requirements for directory categories and published announcements.
6. Confirm Cloudinary upload authorization separately.

## Test plan to implement with the rules
- Non-admin cannot read/write admin queues, accountControls, adminActivity, directoryCategories or draft announcements.
- Admin claim can perform only the documented moderation transitions.
- Business owner cannot approve/reject or verify own listing.
- Reviewer cannot approve/reject own review.
- Report author cannot change support/community moderation fields.
- Member cannot disable or reactivate any account.
- Public user can read only approved businesses, approved reviews and published announcements where those features are public.
- Every denied write is tested against the emulator; no claim of passing until tests are actually executed.
