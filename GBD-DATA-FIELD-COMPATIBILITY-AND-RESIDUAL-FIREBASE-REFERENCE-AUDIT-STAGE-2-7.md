# GBD Data-Field Compatibility and Residual Firebase Reference Audit — Stage 2.7

Branch: `gbd-isolated-firebase-dec13`
Scope: compare known isolated Firestore sample documents against the audited current client source; inspect a targeted set of Firebase bootstrap and application files for residual production project references. Read-only inspection; no data or application code changed.

## 1. Observed legacy/sample document fields versus current source

The following sample-document shapes were previously inspected in the isolated `gbd-rebuild` Firestore project. This table records compatibility risks, not a claim that every document in a collection has the same shape.

| Collection | Sample fields observed | Current client/source expectations observed | Compatibility risk |
|---|---|---|---|
| `posts` | `authorUid`, `authorName`, `authorPhotoURL`, `authorUsername`, `text`, `photos`, timestamps | Feed/post operations use `authorId` as the author UID field | Existing documents may fail ownership checks or display paths if rules/client assume only `authorId`. Determine whether to support both during migration or migrate documents. |
| `users/{uid}` | `uid`, `fullName`, `photoURL`, `coverPhotoURL`, `bio`, `username`, timestamps, email | Current profile code has additional/newer names in parts of the app, including `displayName`, `profilePhoto`, and `coverPhoto`; block list uses `blockedUsers` | Rules must not assume one canonical profile schema until every reader/writer and existing record is reconciled. |
| `publicProfiles/{uid}` | `uid`, `fullName`, `photoURL`, `coverPhotoURL`, `bio`, `username` | Current UI reads some newer aliases such as `profilePhoto` and also reads legacy `photoURL`; identity/name fallbacks differ by surface | Public profile reads may render differently across inbox, member discovery, and profile pages. A migration must preserve public UID/document ID consistency. |
| `conversations/{id}/messages/{id}` | `senderId`, `text`, `createdAt` | Current communication code supports media fields, reply/forward metadata, savedBy, deliveredTo/readBy, edits, delete-for-everyone, and call event records | Existing basic messages remain valid, but rules must validate optional feature fields only when present and enforce immutable sender/time fields. |
| `conversations/{id}` | `participants`, `createdAt` | Current code expects participants plus conversation type, business/customer/owner identity, last-message metadata, unread counts, typing, archive/pin/mute arrays, and optional wallpaper fields | Old/minimal conversations may lack optional fields; rules should not require all optional keys for reads or unrelated updates. |

## 2. Compatibility policy before rules

1. Do not rename fields or bulk-migrate data as part of the rules rollout.
2. Establish a canonical field map for each collection, including explicitly supported legacy aliases and which alias is authoritative for ownership.
3. For owner checks, use the actual authenticated UID field and/or trusted document ID; never trust a display name or email.
4. Use allowlists for create/update fields and preserve unknown legacy fields only where there is a documented safe reason.
5. Test rules against both legacy sample documents and newly created documents.
6. If dual-read/dual-write compatibility is chosen, set a retirement date and migration verification plan; avoid indefinite uncontrolled schema aliases.
7. Base64 image data in Firestore profile fields requires a separate size/performance review; do not assume those values are ordinary short text fields.

## 3. Targeted residual production Firebase reference scan

Inspected these current-branch files: `firebase-config.js`, `.firebaserc`, `firebase.json`, `index.html`, `home.html`, `settings.js`, `auth-guard.js`, `presence.js`, `public-member.html`, `members.html`, `member.html`, and `admin/admin-guard.js`.

Findings:

- `firebase-config.js` points the app SDK at project ID `gbd-rebuild`, auth domain `gbd-rebuild.firebaseapp.com`, and storage bucket `gbd-rebuild.firebasestorage.app`.
- `.firebaserc` uses `gbd-rebuild` as the default project and retains `global-business-director-7b2ee` under the explicit `production` alias. This is intentional targeting metadata; deployment commands must continue to use the default or explicit isolated project and must not target the production alias.
- `index.html` still contains production Firebase Hosting URLs in canonical, Open Graph, structured-data, and application URL metadata. These are website identity/SEO references, not Firebase SDK initialization. They were deliberately not rewritten during this isolated Firebase migration because changing canonical URLs can affect search indexing and the intended public domain.
- No production project ID, production Firebase app domain, or production Storage bucket reference was found in the other inspected files in this targeted pass.
- `firebase.json` contains no literal production project ID in the inspected content.

**Scan limitation:** this is a targeted scan of 12 high-value files, not a complete byte-for-byte scan of every repository file or generated asset. Do not describe the repository as fully free of production references until the full tracked-file scan is completed.

## 4. Next gates

- Complete a repository-wide tracked-file scan for production Firebase identifiers, API keys, hosting URLs, and embedded SDK configs; classify intentional SEO/canonical references separately from runtime Firebase references.
- Reconcile the exact field map with source readers/writers and representative documents before writing final Firestore rules.
- Keep rules deny-by-default for unresolved fields and paths.
- Run emulator tests against both legacy and current document shapes before any rules deployment.

No Firestore rules, indexes, documents, authentication users, Storage objects, production resources, or deployments were changed.
