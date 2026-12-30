# GBD Verification Approval and Payment Workflow

Status: design contract for the isolated review branch. This document does not implement the workflow, change Firestore rules, connect a payment provider, or deploy anything.

## 1. Current implementation finding (review branch)

The review branch now contains these trusted backend components:
- Owner-authenticated application submission callable with validation, ownership/eligibility checks, duplicate-pending protection, resubmission after `more_info` or `rejected`, and an audit event.
- Owner-authenticated, short-lived upload-slot callable for four evidence categories. Slots bind the owner, business, evidence type, exact immutable object key, expected MIME type/size, and expiry.
- Private Storage rules permit only the exact authorized create operation. Client reads are limited to finalized evidence owned by the applicant; client overwrite and delete are denied.
- Storage finalization verifies ownership, application/business state, upload expiry, exact object key, size, MIME type, and PDF/JPEG/PNG signatures; it stores a SHA-256 digest and immutable evidence history.
- Admin-only review callable records approve, reject, or more-information decisions with audit events. Approval explicitly does not issue a badge.
- Admin-only evidence-access callable returns a 60-second, read-only signed URL after checking the finalized evidence record and upload slot.
- Admin review inbox now has evidence-view controls. The popup flow has been adjusted to open synchronously before the callable completes.

Owner application page status:
- The owner-facing page is now connected on the review branch. It loads the signed-in owner's approved business listings, submits the application through the trusted callable, requests short-lived evidence upload slots, and uploads selected PDF/JPEG/PNG files to private Storage.
- The page supports recovery of a pending application by preserving already-finalized evidence and requesting slots only for missing evidence categories.
- After upload, the page polls the owner's application document for server-side evidence finalization. It distinguishes upload completion from successful secure file checks and clearly states that a finalized evidence upload is not a verification approval or badge.
- Firebase initialization is restricted to the explicit review hostname for the owner page; other hosts are not allowed to submit through this review flow.

Latest validation status:
- The earlier upload-slot/finalizer commit passed the full CI workflow.
- The Admin evidence controls and callable tests passed their earlier CI run.
- The current at-least-once Storage event retry hardening is committed on the review branch. The newest CI run is still in progress; do not treat that correction as fully validated until it completes.
- Manual end-to-end browser testing against the non-production Firebase project remains outstanding.

Still not connected:
- No payment initiation, payment-provider webhook/confirmation, payment records, or trusted badge-granting backend is implemented.
- Provider, fee, currency policy, refund/dispute handling, and receipt requirements remain undecided; do not invent them.
- The owner and Admin flows have not yet been manually exercised end-to-end in a browser against the review project.

The legacy `business-verification-evidence.js` module validates an older metadata-only object-key format under `verification-evidence/{id}/...`; the current upload-slot flow uses `business-verification/{businessId}/{ownerUid}/{evidenceType}/{slotId}`. The current Functions entry point does not import that legacy validator. Keep it clearly classified as legacy and do not treat its old key format as the current upload contract.

## 2. Required separation of states

Keep business-listing moderation separate from verification and payment.

### Business listing
- `status`: `pending`, `approved`, `rejected`, or `suspended`.
- Only an approved, non-suspended listing may be eligible for public publication.
- Listing approval does not mean the business is verified.

### Verification review
- `verificationStatus`: `not_requested`, `pending`, `more_info`, `approved`, or `rejected`.
- `verificationRequestedAt`: server timestamp.
- `verificationReviewedAt`: server timestamp, set by trusted review action.
- `verificationReviewedBy`: Admin UID, private.
- `verificationDecisionNote`: private Admin note; never copied to a public projection.
- `verificationEvidence`: private evidence references/metadata; never copied to a public projection.
- A request may be approved only after the required evidence has been reviewed.
- `more_info` returns the request to the owner for additional evidence; resubmission returns it to `pending`.

### Payment
Use a separate private payment record, not an owner-editable business field as proof of payment. Suggested path: `businessVerificationPayments/{paymentId}`.

Suggested fields:
- `businessId`, `ownerId`
- `purpose: "business_verification"`
- `provider` (chosen only when payment integration is selected)
- `providerReference` (unique provider transaction reference)
- `amountMinor`, `currency`
- `status`: `initiated`, `pending`, `confirmed`, `failed`, `refunded`, or `disputed`
- `createdAt`, `confirmedAt`, `updatedAt`
- `providerEventId` or equivalent idempotency key

The client may request payment initiation only after verification review is approved. The client must never be allowed to mark a payment confirmed. A trusted server must verify the provider's signed webhook or server-to-server transaction status, match business, owner, purpose, amount and currency, and process each provider event idempotently. A browser redirect or success message is not proof of payment.

## 3. Badge eligibility — server-computed only

The trusted backend may set `verified: true` only when all conditions are true:
1. The business listing `status` is `approved`.
2. The verification request `verificationStatus` is `approved`.
3. The matching verification payment is `confirmed`.
4. The payment is for this business and this verification purpose, and its amount/currency match the server-created payment request.
5. The payment has not been refunded, disputed, reversed, or invalidated.
6. The business is not suspended or deleted.

Otherwise the backend must set `verified: false` or remove the public badge. The website and Admin browser must not calculate or write this trusted flag.

## 4. Allowed state transitions

- Owner: `not_requested -> pending` (submit verification request and evidence).
- Admin: `pending -> more_info | approved | rejected`.
- Owner: `more_info -> pending` (provide requested additional evidence).
- Payment system: after Admin approval, `initiated -> pending -> confirmed | failed`.
- Trusted backend: recompute badge after every relevant review, listing, and payment event.
- Trusted backend: `confirmed -> refunded | disputed` when confirmed by provider; immediately remove badge eligibility.
- Admin may revoke verification through a separately audited action; this also removes badge eligibility.

Do not allow direct owner transitions to `approved`, `rejected`, or payment `confirmed`.

## 5. Admin interface behavior

The verification queue should show the submitted evidence and review status, with three review actions:
- Approve verification — records the decision only; it does not display the badge and does not collect payment.
- Request more information — records a private request and returns the item to the owner.
- Reject verification — records the decision and private reason; no payment should be initiated.

Only after approval should the owner see the payment step. Display the badge only after the trusted payment confirmation has been received and all eligibility checks pass.

The existing Admin button that simultaneously writes `verified: true` and approves verification must be replaced during implementation.

## 6. Firestore security requirements

- Owner may submit a request and permitted evidence metadata, but cannot approve/reject it, set reviewer fields, or write `verified`.
- Admin review writes must be authenticated and validated. Prefer a trusted callable/server endpoint for transitions that affect badge state.
- Payment records are private. Owners may read only their own relevant payment status; clients cannot create a confirmed payment or alter provider references, amount, currency, or confirmation timestamps.
- Public business projection contains only approved public business fields and the trusted computed `verified` boolean. Never include payment details, evidence, owner email, reviewer notes, or private address.
- Public projection writes/deletes are server-only.
- Record an immutable or append-only private audit event for each review decision, payment confirmation/reversal, badge grant/revocation, and projection change.

## 7. Idempotency and failure handling

- Payment provider events must be deduplicated by provider event ID/reference.
- Repeated approval or webhook delivery must not create duplicate charges or duplicate audit outcomes.
- Recompute eligibility from current authoritative business, review, and payment records; do not trust event payload fields alone.
- If payment confirmation cannot be verified, leave payment pending and keep the badge off.
- If a business becomes rejected, suspended, or deleted, unpublish it and remove its badge regardless of payment history.
- A scheduled reconciliation job should repair stale badge/projection state from authoritative records.

## 8. Implementation gates

Before implementation:
1. Confirm the intended non-production Firebase project is `gbd-rebuild`; resolve old project references in review configuration.
2. Decide the payment provider, fee, currency policy, refund/dispute handling, and receipt requirements.
3. Confirm exactly which identity and business evidence GBD will collect and how it will be stored privately.
4. Approve the field contract and Admin/owner experience.

Then implement in the review branch only, with Firebase Emulator tests for every state transition, unauthorized writes, forged client payment confirmations, duplicate webhooks, refunds/disputes, suspension/deletion, and public projection contents.

No production configuration, Firestore rules, data, payment provider, website deployment, or live backend may be changed without explicit release approval.
