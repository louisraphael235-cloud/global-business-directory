# GBD Public Business Projection — Reader Inventory

**Date:** 29 December 2026  
**Branch:** `review/firestore-rules-hardening-v2`  
**Purpose:** Identify business-document readers that must move to a sanitized `publicBusinesses/{businessId}` projection before public access to full `businesses` documents can be restored.

**Status:** Static source audit only. No application files, Firestore documents, Firebase configuration, rules deployment, or production environment were changed.

## Why the projection is required

The hardened review rules restrict full `businesses/{businessId}` documents to the owner and Admin because the current create writers store `ownerEmail` in those documents. Firestore rules cannot hide selected fields from a reader of a document. Public directory and business detail pages therefore need a separate document containing only approved public fields.

The projection must be written/updated by trusted backend code after business approval and after approved public-field changes. It must be removed or marked unavailable when a listing is rejected, suspended, deleted, or otherwise no longer public. Clients must not be able to self-publish or self-verify a projection.

## Reader inventory

| File / area | Current business read | Data currently consumed | Required treatment |
|---|---|---|---|
| `index.html` public directory | Queries `businesses` where `status == approved` | businessName, description, category, city, country, address, photos, profilePhoto, coverPhoto, phone, website, verified, createdAt, document ID | Move to `publicBusinesses`. Decide explicitly whether address, phone and website are public fields. Do not include ownerEmail or owner-only moderation fields. |
| `home.html` Discover businesses | Queries approved `businesses`, limit 5 | businessName, verified, category, city, country, document ID | Move to `publicBusinesses`; only needs a small public summary. |
| `business.html` public detail | Reads `businesses/{id}` directly and rejects non-approved status | businessName, verified, description, category, city, country, address, offerings, phone, website, photos, profilePhoto, coverPhoto, ownerId; also uses ownerId to decide whether to show owner-only controls | Public detail must read sanitized projection. Owner-only editing/media actions must separately read the private business record after confirming the signed-in owner. Never expose ownerId as a public authorization mechanism. |
| `messages.html` business messaging | `startForBusiness` reads `businesses/{id}` | status, ownerId, businessName and likely fields copied into conversation creation | Read public business summary for public availability/name, then obtain owner relationship through a safe trusted flow or authenticated owner-authorized lookup. Do not place owner email in conversation metadata. |
| `notifications.html` business-follow notifications | Watches businesses owned by current user | business document ID and businessName for notification text | This is an owner-scoped read; it may remain on private `businesses` if rules allow the owner query. No public projection required for this reader. |
| `nav-badges.js` business-follow badge counts | Watches `businesses` where `ownerId == auth.uid`, then follows for each business | business document ID only | Owner-scoped private read can remain. It does not need public business fields. |
| `businesses.html` My Listings | Queries `businesses` where `ownerId == auth.uid` | Full owner listing data for edit form, status, verification state and media | Keep on private `businesses`; owner-only. Do not redirect this screen to the public projection. |
| `member.html` profile business manager | Queries `businesses` where `ownerId == currentUser.uid` | Business name, category, city/country, status, verificationStatus, verified, photos, profile/cover photos and edit fields | Keep on private `businesses`; owner-only. Verification requests must remain a separately validated owner action. |
| `admin/review.html` | Queries pending businesses and pending verification requests | Full moderation fields, business details, ownerId and legacy ownerEmail | Keep Admin-only on private `businesses`. Migrate owner email display to Admin-authorized `users/{ownerId}.email` before removing legacy ownerEmail. |
| `admin/members.html` | Loads all businesses for Admin member/business overview | ownerId, businessName, description, profilePhoto, plus private user email joined from `users` | Keep Admin-only on private `businesses`; current page already obtains email from users by ownerId. |
| `admin/settings.html` | No business collection read found | — | No projection dependency found in this pass. |

## Required projection contract — proposed, not yet implemented

Suggested document path: `publicBusinesses/{businessId}`.

Candidate fields (subject to explicit public-contact policy):
- `businessId`
- `businessName`
- `category`
- `country`
- `city`
- `description`
- `offerings`
- `profilePhoto`
- `coverPhoto`
- `photos`
- `verified` (only from approved verification state)
- `publicListing` or equivalent publication flag
- `publishedAt`
- `updatedAt`

Fields that must not be copied:
- `ownerEmail`
- private user email, authentication identifiers not required for public display, admin notes, review evidence, verification documents, moderation notes, private contact data, or any internal account-control data.

**Policy decision still required:** the current public detail page displays business phone, website, and full address/service area. Decide whether each is public by default, owner-controlled, or hidden until a visitor signs in. The residential address of a person must never be treated as a business public address.

## Migration and implementation sequence

1. Confirm the exact public field policy, especially phone, website and street address.
2. Build a trusted backend projection writer; client writes to `publicBusinesses` must be denied.
3. Backfill only businesses whose moderation status is approved and whose public fields pass validation.
4. Update `index.html` and `home.html` public queries to use `publicBusinesses`.
5. Update `business.html` to use the projection for public rendering and a separate owner-authorized private read for owner controls.
6. Update `messages.html` business initiation so it does not depend on exposing the private business record to ordinary users.
7. Keep `businesses.html`, `member.html`, `admin/review.html`, `admin/members.html`, `notifications.html`, and `nav-badges.js` on private owner/Admin queries where appropriate.
8. Migrate Admin review's owner email lookup from legacy `businesses.ownerEmail` to `users/{ownerId}.email`.
9. Test anonymous reads, signed-in reads, owner edits, approval/rejection, verification, follow, chat initiation, and stale/unpublished projection removal in the Firestore Emulator.
10. Only after all tests pass, review the exact diff and request explicit release approval. Do not deploy automatically.

## Important security observations

- `business.html` currently uses a public business document to determine whether the viewer is the owner. A public projection should not carry owner-only edit authority. Owner checks must be enforced by rules against the private business document.
- The public business detail page exposes phone, website and address today. A projection would make that exposure deliberate and bounded, not automatically remove it. The field policy must be agreed before implementation.
- Owner-scoped reads in `businesses.html`, `member.html`, `nav-badges.js`, and `notifications.html` are distinct from public directory reads and should not be broken by a broad migration.
- Admin readers must continue to access pending/unapproved listings; they must not be switched to the public projection.
- The inspected app pages still contain Firebase configuration pointing at the older `global-business-director-7b2ee` project in several places. Project alignment remains a blocker before any meaningful Emulator/integration/release test.

## Validation and safety status

- Repository source was inspected on `review/firestore-rules-hardening-v2`.
- The inventory is based on static code inspection; runtime behavior and complete repository-wide coverage are not certified.
- No website code or Firestore data was modified.
- No Firebase rules were compiled or deployed.
- Production remains untouched.
