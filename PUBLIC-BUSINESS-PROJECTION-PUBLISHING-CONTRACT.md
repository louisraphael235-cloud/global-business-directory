# GBD Public Business Projection — Publishing Contract

**Date:** 29 December 2026  
**Branch:** `review/firestore-rules-hardening-v2`  
**Status:** Architecture proposal only. No backend writer, rules, website code, Firestore data, or production configuration changed.

## 1. Security boundary

The private source of truth remains `businesses/{businessId}`. The public directory reads only `publicBusinesses/{businessId}`.

Ordinary browser clients must have no create, update, or delete permission on `publicBusinesses`. Only a trusted backend using Firebase Admin SDK (or an equivalently protected server identity) may publish, update, or remove projection documents. Never put service-account credentials or Admin SDK credentials in browser code, public repository files, or Cloudflare client bundles.

The repository currently has no identified business-projection writer or Firebase Functions backend. A backend must be deliberately added and configured for the intended Firebase project before this architecture can operate.

## 2. Public-field policy

### Public by default after listing approval
- `businessId` (document ID is also the business ID)
- `businessName`
- `category`
- `country`
- `city`
- `description`
- `offerings`
- `profilePhoto`
- `coverPhoto`
- `photos`
- `publishedAt`
- `updatedAt`

### Explicit owner opt-in required
- `publicPhone`
- `publicWebsite`
- `publicAddress`

The owner-facing business editor should have separate controls for phone, website, and address visibility. Each defaults to off. Address visibility must include a clear confirmation that the address is a public business location and is not a private residential address. A phone or website may be present on the private business record without being copied into the public projection.

### Never copy to the public projection
- `ownerEmail`, login email, private phone/contact details
- Admin notes, internal moderation notes, support messages
- Verification evidence/documents or payment details
- Private account controls, authentication tokens, private user profile fields
- Internal rejection reasons unless a separately designed public explanation is explicitly approved

Do not expose `ownerId` merely to support client-side owner checks. Owner permissions must be enforced against the private source document by Firestore rules.

## 3. Proposed projection shape

Example only:

```json
{
  "businessId": "BUSINESS_DOCUMENT_ID",
  "businessName": "Example Business",
  "category": "Professional Services",
  "country": "Nigeria",
  "city": "Abuja",
  "description": "Public business description",
  "offerings": ["Service one", "Service two"],
  "profilePhoto": "https://...",
  "coverPhoto": "https://...",
  "photos": ["https://..."],
  "publicPhone": null,
  "publicWebsite": null,
  "publicAddress": null,
  "verified": false,
  "publishedAt": "SERVER_TIMESTAMP",
  "updatedAt": "SERVER_TIMESTAMP"
}
```

This is a schema illustration, not a real record. Use Firestore Timestamp values, not the string shown in this example. Optional public contact fields should be omitted or null when the owner has not opted in. The backend must validate allowed keys, field types, string lengths, URL schemes, and photo count/URL policy before writing.

The `verified` value must be computed by trusted code from the authoritative verification workflow; it must never be copied from a client-supplied boolean. The badge should only be published after GBD review approval and confirmed payment, not merely because a user requests verification or pays.

## 4. Trusted publishing lifecycle

1. **Business submitted:** the private business document is created as pending. No public projection is created.
2. **Listing approved:** Admin changes the private listing status to approved. A trusted backend validates the source document and creates the public projection.
3. **Owner edits public fields:** the private business document remains the source of truth. A trusted backend refreshes the projection only after validating the changed fields and any required re-review.
4. **Listing becomes pending, rejected, suspended, or deleted:** trusted backend removes the public projection (or disables it in a way public readers cannot query). Do not leave stale listings discoverable.
5. **Verification request:** a request alone does not change the public badge.
6. **Verification approved and payment confirmed:** trusted backend may set `verified: true` in the projection after independently checking both authoritative conditions.
7. **Verification revoked/refunded/invalidated:** trusted backend removes the badge promptly and records the internal reason in a private audit record, not in the public projection.

Backend handlers must be idempotent, handle retries, and re-check the current source document before publishing so delayed events cannot resurrect an unapproved listing.

## 5. Backend implementation recommendation

Preferred approach: add a Firebase Cloud Functions backend using the Firebase Admin SDK, configured explicitly for the intended project (`gbd-rebuild`) after the project mismatch is resolved.

Suggested responsibilities:
- Trigger on business create/update/delete and relevant moderation/verification state changes.
- Read the current private business document using Admin SDK.
- Validate listing status, field allowlist, lengths, URLs, media limits and owner visibility preferences.
- Build the public projection from an explicit allowlist; never spread/copy the source document wholesale.
- Write or delete `publicBusinesses/{businessId}`.
- Record private audit events for publish/unpublish failures and state transitions.
- Use least-privilege deployment configuration and never expose credentials to the browser.

A scheduled reconciliation job should periodically compare approved private listings with projections and repair stale/missing projections. It should not publish malformed or incomplete source records.

## 6. Firestore access policy after migration

- `publicBusinesses`: anonymous/public read of valid published projection documents; all client writes denied.
- `businesses`: owner and Admin reads; owner writes restricted to validated editable fields; moderation/verification transitions Admin-only or trusted backend-only as designed.
- Admin review screens continue using private business records and private user records.
- Public pages use only `publicBusinesses` for directory cards and public business detail.
- Messaging must not use a public projection to grant authority or reveal private owner data. Use a trusted initiation endpoint or a separately authorized owner lookup.

Rules must also prevent a client from setting or changing `verified` through any public projection path.

## 7. Migration and release order

1. Confirm this public-field policy.
2. Resolve old/new Firebase project references and select the intended project.
3. Add and test the trusted backend in a non-production environment.
4. Add deny-client-write/public-read rules for the projection in the review rules only.
5. Backfill only approved, valid business records; do not bulk-copy all existing fields.
6. Update public readers and preserve private owner/Admin workflows.
7. Run Emulator and integration tests for approval, edit/resubmission, rejection, suspension, deletion, contact opt-in/out, verification approval/payment, retries, and anonymous reads.
8. Review complete code/rules diff and obtain explicit release approval before deployment.

## 8. Validation and safety status

- Policy and backend lifecycle documented for review.
- No backend writer exists in the inspected repository.
- No code, Firestore documents, rules, Firebase project settings, Worker, Hosting, or production data changed.
- No emulator or integration tests run.
- This document is not deployment approval.
