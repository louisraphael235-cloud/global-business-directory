# Cloudinary Upload and Media Security Audit — Stage 2.10

Branch: `gbd-isolated-firebase-dec13`
Scope: tracked application source inspected for Cloudinary upload endpoints, presets, client validation, URL validation, and media persistence.
Status: source review only. No Cloudinary dashboard, API secrets, upload preset settings, stored assets, or production configuration were accessed or changed.

## Findings

### 1. Shared unsigned preset is used throughout the browser
The inspected upload paths use cloud `xx3luuyj` and preset `gbd_business_photos`. Requests send `upload_preset` directly from browser code to `https://api.cloudinary.com/v1_1/xx3luuyj/...`. No server-side signing or authenticated upload broker was found in these inspected paths. The cloud name and preset name are identifiers, not API secrets; no API secret was identified in the inspected excerpts.

Affected flows include:
- `businesses.html`: business profile, cover, and gallery images.
- `business.html`: business profile/cover photos and business-post images.
- `member.html`: member profile/cover/gallery images and business listing images.
- `home.html`: feed post images.
- `community.html`: community post image.
- `communication.js`: chat images, voice/audio media, and chat wallpaper images.

### 2. Browser-side restrictions are not an upload security boundary
Several image forms check MIME type and size in JavaScript (commonly JPG/PNG/WebP, 5 MB; galleries up to 10; posts up to 4). Chat audio checks audio MIME and 8 MB; wallpaper checks image MIME and 15 MB before optional client-side conversion. These checks improve user experience but can be bypassed by calling the Cloudinary upload endpoint directly. The actual preset restrictions (allowed formats, resource types, maximum file size, folder restrictions, overwrite, moderation, and rate/abuse controls) cannot be confirmed from repository source.

### 3. One preset spans different resource types
Image uploads use the `image/upload` endpoint, chat image/wallpaper uses `auto/upload`, and voice media uses `video/upload`. All use the same unsigned preset. The preset must be explicitly configured to allow only the required resource types and formats; audio/video support should not be granted broadly just to make voice notes work. Prefer separate least-privilege presets for images and audio/video if Cloudinary configuration supports the needed constraints.

### 4. Folder values are supplied by the client
The browser appends folder names such as `global-business-directory/members`, `/posts`, `/community`, `/messages`, and `/chat-wallpapers`. Client-provided folder values are not authorization. Confirm preset-level folder controls and prevent callers from selecting arbitrary folders or overwriting existing assets.

### 5. URL checks are inconsistent and do not establish asset ownership
Some readers accept HTTPS URLs whose hostname is `res.cloudinary.com`; other helpers use a string prefix check. These checks do not verify the expected cloud-name path, resource type, folder, public ID, or ownership. A URL on the Cloudinary delivery domain is not proof that the asset belongs to the current user or to GBD. Firestore rules cannot inspect the bytes of an uploaded file or prove ownership of a Cloudinary asset.

### 6. Deletion and orphan cleanup need a lifecycle plan
Profile/gallery removal updates Firestore profile fields or arrays; business photo removal updates listing fields; message/post deletion is handled separately in app data. No Cloudinary authenticated delete operation was identified in the inspected upload paths. Removed assets may remain stored and billable. Do not add client-side delete credentials; use a trusted server-side cleanup workflow after ownership and reference checks.

## Required remediation before public launch

1. Inspect the Cloudinary console preset `gbd_business_photos` directly. Record its signing mode, allowed formats/resource types, maximum file size, allowed folders, overwrite/unique filename settings, access mode, moderation, and any upload rate controls. The source code cannot prove these settings.
2. Replace broad unsigned direct uploads with a trusted server-side upload authorization flow (or tightly restricted separate unsigned presets only where unavoidable). Enforce authenticated UID, permitted purpose, MIME/resource type, size, folder, and quotas server-side.
3. Separate image uploads from audio/video uploads. Keep voice media on a narrowly constrained resource type and allowed audio formats; do not enable arbitrary `auto` or video uploads for all clients.
4. Validate returned Cloudinary asset identifiers against the authenticated user and intended purpose before persisting them. Store structured asset metadata (public ID, resource type, format, bytes, owner UID, purpose) rather than relying only on a delivery URL.
5. Standardize URL validation to exact HTTPS Cloudinary host and expected cloud path, but treat this only as delivery validation—not authorization.
6. Add rate limits, per-user storage/upload quotas, abuse monitoring, and a cleanup job that deletes only verified unreferenced assets through a server-side credential.
7. Add tests for oversized files, spoofed MIME, unsupported formats, wrong resource type, arbitrary folder, cross-user asset references, URL host/path spoofing, duplicate/overwrite attempts, and upload flooding.

## Security decisions still outstanding

- Actual Cloudinary preset configuration and whether unsigned uploads are enabled.
- Whether the preset permits audio/video and what formats/resource types it accepts.
- Trusted backend choice for signed upload authorization and deletion.
- Asset ownership metadata and per-user quotas.
- Retention/deletion policy for removed photos, posts, messages, and wallpapers.


## Dashboard verification — 13 December 2026

The owner inspected the Cloudinary console for product environment `xx3luuyj (Test)` and expanded the `gbd_business_photos` preset. The following settings were visible:

- Preset name: `gbd_business_photos`.
- Signing mode: **Unsigned**.
- Asset folder: `global-business-directory`.
- Overwrite assets with the same public ID: disabled.
- Generated public ID: the UI displayed the option to auto-generate an unguessable public ID; this was the selected option as reported by the owner.
- Generated display name: use the filename of the uploaded file as the asset's display name.

The preset list also showed `gbd_voice_notes` as **Unsigned**, with `overwrite:false`, `unique filename:true`, `use filename:false`, and `disallow public id:true`. The `gbd_business_photos` list row showed `overwrite:false`, `unique filename:false`, and `use filename as display name:true`.

The dashboard details supplied so far do **not** show allowed formats, resource types, maximum file size, access mode, moderation, or rate controls. Those remain unverified. The fixed asset folder is an organizational default, not proof of authorization or a server-enforced per-user folder boundary.

### Updated conclusion

Unsigned browser upload is confirmed for both named presets. The business preset's unguessable generated public ID and disabled overwrite reduce predictable-ID collisions and replacement risk, but do not authenticate uploaders or establish ownership. Do not treat these settings as sufficient protection. No dashboard settings were changed.


### Additional preset editor tabs inspected — 13 December 2026

The owner also inspected the `Transform`, `Manage and Analyze`, `Optimize and Deliver`, and `Advanced` tabs for `gbd_business_photos`.

- **Transform:** The editor showed incoming/eager transformation examples and an asynchronous eager-transformation option. No active custom transformation was confirmed.
- **Manage and Analyze:** The editor showed optional tags, context metadata, manual moderation, face coordinates, perceptual hash, quality analysis, predominant colors/histogram, media metadata, auto chaptering, auto transcription, and video details. No enabled state was confirmed for these options.
- **Optimize and Deliver:** Delivery type showed `Upload`. Access control showed `Select...`; no selected access-control rule was visible. Format conversion showed no specific format. Allowed formats showed an empty/no-list state in the supplied view. The discard-original-filename option was visible, but its selected state was not confirmed.
- **Advanced:** The editor showed notification URL, asynchronous upload, eval script, on-success script, proxy, headers, return-delete-token, and CDN invalidation options. No configured notification URL or proxy was supplied; enabled states for the remaining toggles were not confirmed. The displayed JavaScript examples are UI examples and are not treated as active configured scripts.


- **Addons:** The editor displayed available background removal, auto-tagging, moderation/malware detection, AI media analysis, OCR, facial analysis, document conversion, and video transcription add-ons with `Add to Preset` controls. No applied add-on was identified in the supplied view. Availability in the catalog does not mean an add-on is active.

The owner confirmed that the preset review is complete and asked to proceed without repeating requests to revisit the same settings. Accordingly, any setting whose selected state was not visible remains marked **unverified**, rather than inferred to be disabled. No settings were changed or saved.

## Safety and scope

This audit made no application code changes, no Cloudinary changes, no Firebase changes, and no deployment. Dashboard verification was limited to the visible preset details recorded above; other restrictions remain unverified.


### Voice-note preset editor — General tab — 13 December 2026

The owner opened the gbd_voice_notes preset in the xx3luuyj (Test) environment. The General tab showed:

- Preset name: gbd_voice_notes; signing mode: **Unsigned**.
- PID: 9c286f24-0a3e-42de-8b1f-7b8ef4cdf941.
- Asset folder displayed as samples/ecommerce with gbd_voice_notes.
- Overwrite assets with the same public ID: disabled.
- Generated public ID: the editor displayed the option to auto-generate an unguessable public ID value.
- Preset-list settings: unique filename enabled, disallow public ID enabled, use uploaded filename disabled, and use asset folder as public ID prefix disabled.

The preset is therefore confirmed as an unsigned browser-upload preset. Unique filenames, disabled overwrite, and disallowing caller-supplied public IDs reduce collision/replacement risks, but do not authenticate the uploader or establish ownership. The asset folder shown is an organizational setting and is not an authorization boundary. Allowed resource types, formats, maximum file size, and other upload restrictions remain unverified unless confirmed elsewhere in the preset editor. No settings were changed or saved.


### Voice-note preset editor — Transform tab — 13 December 2026

The owner inspected the Transform tab for gbd_voice_notes. No incoming transformation or eager transformation was entered in the supplied view. The listed popular transformation strings are examples, not confirmed active settings. The asynchronous eager-transformations option was visible, but its selected state was not confirmed. No settings were changed or saved.


### Voice-note preset editor — Manage and Analyze tab — 13 December 2026

The owner inspected the Manage and Analyze tab for gbd_voice_notes. The view displayed optional tags, context metadata, manual moderation, and media-analysis options for face coordinates, perceptual hash, quality analysis, predominant colors/histogram, media metadata (image/video/audio), auto chaptering, auto transcription, and automatic video details. No selected tags, context values, or enabled analysis/moderation settings were confirmed. The options are recorded as available UI controls, not active protections. No settings were changed or saved.


### Voice-note preset editor — Optimize and Deliver tab — 13 December 2026

The owner inspected the Optimize and Deliver tab for gbd_voice_notes. Delivery type displayed Upload. Access control displayed Select... with no selected rule visible. No specific output format was shown. The allowed-formats section displayed its configuration prompt, but no allowed-format list was supplied. The discard-original-filename option was visible, but its selected state was not confirmed. These settings remain unverified; no access restriction or format allowlist is assumed. No settings were changed or saved.


### Voice-note preset editor — Advanced tab — 13 December 2026

The owner inspected the Advanced tab for gbd_voice_notes. Backup displayed Account default. Notification URL had its explanatory prompt, with no configured URL supplied. Async upload was displayed with its description; selected state was not confirmed. Eval script and On success script areas displayed example JavaScript snippets; these are treated as examples, not active configured scripts. Proxy showed an example URL placeholder, with no configured proxy supplied. Headers was listed, with no configured header values supplied. Return delete token and Invalidate CDN cache on overwrite were visible, but their selected states were not confirmed. No settings were changed or saved.


### Voice-note preset editor — Addons tab — 13 December 2026

The owner inspected the Addons tab for gbd_voice_notes. The catalog displayed optional background removal, image/video auto-tagging, image/video moderation and malware detection, AI media analysis, OCR, facial analysis, document conversion, and video transcription add-ons. Add to Preset controls were visible. No add-on was confirmed as applied to this preset. Catalog availability and displayed configuration examples are not treated as active protections. No settings were changed or saved.

### Voice-note preset dashboard review — completion note — 13 December 2026

The owner has supplied the visible contents of all six preset editor tabs (General, Transform, Manage and Analyze, Optimize and Deliver, Advanced, and Addons) for gbd_voice_notes. Fields whose selected state or configured value was not visible remain explicitly unverified; they are not assumed disabled. The confirmed unsigned mode remains a material risk because direct browser uploads are not authenticated by the preset. No Cloudinary setting was changed or saved.


## Application implementation audit — voice notes and chat media — 13 December 2026

Inspected the isolated-branch source in communication.js, including uploadCloudinaryFile(), uploadCloudinaryAudio(), uploadChatMedia(), sendMediaMessage(), voice recording/preview handling, and persistOutgoingMessage(). Also inspected image-upload call sites in member.html, businesses.html, business.html, home.html, and community.html.

### Confirmed implementation findings

1. **Dedicated voice preset is not used by the voice-note upload function.** communication.js uploadCloudinaryAudio() appends upload_preset=gbd_business_photos, then posts to https://api.cloudinary.com/v1_1/xx3luuyj/video/upload. The dashboard-confirmed gbd_voice_notes preset is therefore not selected by this function. This is a concrete preset mismatch.
2. **Voice recordings use Cloudinary's video resource endpoint.** The browser validates that the selected Blob has an audio MIME type and is no larger than 8 MB, then sends it to video/upload. This resource-type choice is consistent with Cloudinary's audio/video resource handling, but the active preset must explicitly permit the required audio formats/resource type. Dashboard details supplied so far do not establish that permission.
3. **Client-only validation.** The 8 MB and audio MIME checks occur in communication.js before upload. They can be bypassed by direct requests and must not be treated as server-enforced upload limits.
4. **The generic chat media helper uses the business-photo preset.** uploadCloudinaryFile() uses gbd_business_photos and the auto/upload endpoint for chat images and chat wallpaper photos. The wallpaper path accepts image/* up to 15 MB before optional client-side conversion; the image path applies JPG/PNG/WebP and 5 MB checks. These are client-side checks.
5. **Upload results are stored primarily as delivery URLs.** sendMediaMessage() persists mediaType, mediaUrl, optional durationSeconds, text, and message sender/time fields through persistOutgoingMessage(). No Cloudinary public_id, resource_type, format, bytes, owner UID, or upload-purpose metadata is added in this path. A URL alone does not provide a strong ownership record.
6. **Other image flows also upload directly from the browser.** The inspected business, member, home-feed, business-post, and community-post flows call Cloudinary directly with unsigned presets. Client-side checks and client-supplied folder values do not authorize the uploader.
7. **Voice recording flow includes a local preview before upload.** MediaRecorder records locally, then the user sends the preview; upload occurs in uploadCloudinaryAudio() when sendMediaMessage() is called. The local preview is not a security control for the remote upload.

### Required correction plan — not implemented

- Change the voice upload path to use the dedicated gbd_voice_notes preset, after confirming through a trusted test upload or Cloudinary configuration evidence that it accepts only the required audio resource type/formats and appropriate size limits. Do not change the endpoint casually; retain the Cloudinary resource type required for audio.
- Configure restrictive preset-level format/resource-type/size controls where Cloudinary supports them, and keep the business-photo preset for image-only purposes. Avoid sharing an image preset with voice uploads.
- Replace unrestricted unsigned browser uploads with a trusted authenticated upload authorization service, or document and enforce the narrowest possible unsigned-preset constraints as an interim measure. Enforce authenticated UID, upload purpose, resource type, MIME/format, size, folder, and quotas server-side.
- Persist structured Cloudinary asset metadata alongside the delivery URL: public_id, resource_type, format, bytes, authenticated owner UID, and purpose. Validate the returned upload response before saving the message.
- Add tests for wrong preset, unsupported audio MIME/format, oversized audio, wrong resource type, arbitrary folder, spoofed direct upload, cross-user asset references, and missing/invalid asset metadata.

### Scope and verification

This was a read-only source audit on branch gbd-isolated-firebase-dec13. No application code, Cloudinary preset, Firebase data/rules, or production deployment was changed. No browser, Cloudinary upload, Firebase emulator, or end-to-end test was run. Findings describe inspected source, not runtime test results.


## Remaining image-upload paths — 13 December 2026

Inspected upload functions and call sites in home.html, community.html, business.html, member.html, businesses.html, and communication.js on branch gbd-isolated-firebase-dec13.

### Confirmed paths

- home.html uploadPostPhoto(): direct unsigned `image/upload` using `gbd_business_photos`, folder `global-business-directory/posts`. UI allows up to four JPG/PNG/WebP images, max 5 MB each.
- community.html upload(): direct unsigned `image/upload` using `gbd_business_photos`, folder `global-business-directory/community`. Client validates JPG/PNG/WebP and max 5 MB; current inspected input selects one photo.
- business.html uploadOwnerPhoto(): direct unsigned `image/upload` using `gbd_business_photos`, folder `global-business-directory`. Owner UI checks signed-in user matches business owner before updating Firestore, but that UI check does not authorize the Cloudinary upload itself. Business gallery is capped at 10 photos by client logic. Business-post photos use same preset, `image/upload`, posts folder, up to four JPG/PNG/WebP images, max 5 MB each.
- member.html upload(): direct unsigned `image/upload` using `gbd_business_photos`, members folder, JPG/PNG/WebP max 5 MB. uploadBiz(): direct unsigned `image/upload` using same preset for business listing images.
- businesses.html uploadBusinessPhotos(): direct unsigned `image/upload` using `gbd_business_photos`; profile, cover and gallery photos are all uploaded through the same preset. Client-side checks restrict JPG/PNG/WebP and max 5 MB each, with up to 10 gallery photos.
- communication.js uploadCloudinaryFile(): direct unsigned `auto/upload` using `gbd_business_photos`; called for chat images and chat wallpaper. Chat image check is JPG/PNG/WebP max 5 MB. Wallpaper accepts image/* up to 15 MB, with optional browser conversion before upload.
- communication.js uploadCloudinaryAudio(): direct unsigned `video/upload` using `gbd_business_photos`; voice-specific details are documented in the preceding audit section.

### Cross-cutting risks and design decisions

1. The same unsigned business-photo preset is shared across numerous distinct purposes and, in the inspected paths, multiple resource endpoints (`image/upload`, `auto/upload`, and `video/upload`). Separate narrowly scoped presets should be used for profile/business images, posts/community images, chat images/wallpapers, and voice audio where Cloudinary's preset controls permit.
2. Folder strings are supplied by browser code. They are organizational hints, not a trusted user-ownership boundary. A caller can construct a direct request with a different folder unless server-side authorization or restrictive Cloudinary configuration prevents it.
3. Client-side file size, MIME, count and ownership checks improve normal user experience but are bypassable. Enforce corresponding rules in a trusted upload authorization service and validate returned asset metadata before writing Firestore records.
4. The inspected upload helpers generally return only `secure_url`. Firestore media records should retain `public_id`, `resource_type`, `format`, `bytes`, owner UID, and purpose, enabling ownership checks, moderation, deletion, and cost accounting.
5. The business page's owner check protects the intended UI flow but is not proof that a browser upload belongs to that business. Firestore rules must independently protect the business document update and media references.
6. Existing UI removal/deletion of a photo is not evidence that the Cloudinary asset is deleted. The earlier finding remains: no authenticated Cloudinary delete/cleanup flow was identified in the inspected upload paths.
7. Chat wallpaper is saved on the conversation record and therefore appears to be a shared conversation-level choice, not a per-user private setting. This is a product/schema decision to settle before enforcing ownership rules.

### Consolidated correction order

A. Define allowed upload purposes and resource types, maximum bytes, MIME/format allowlists, count/quota limits, folder conventions, and ownership for each feature.
B. Implement a trusted authenticated upload authorization service that derives UID and permitted purpose server-side; never trust browser-provided folder or owner identity.
C. Split presets by purpose and resource type; reserve the dedicated voice preset for audio uploads and validate it with a real controlled test.
D. Persist structured asset metadata with each business/profile/post/community/chat media reference.
E. Add authenticated deletion/cleanup and orphan-asset reconciliation.
F. Test direct-upload bypass, wrong purpose/folder, oversized and unsupported files, cross-user references, deleted/replaced media, and quota exhaustion.

### Scope and verification

Read-only source inspection on the isolated branch. No code, preset, Firebase rules/data, or production deployment changed. No live Cloudinary upload, browser test, emulator test, or end-to-end test was run. This audit confirms implementation patterns in the inspected source; it does not establish the effective limits configured by Cloudinary or Firestore rules.


## Stage 5 — Backend availability and hosting configuration review

Date: 2026-12-13
Scope: read-only review of the isolated branch tree and `firebase.json`.

### Findings

- No `functions/` directory or Firebase Cloud Functions source is present in the isolated branch tree.
- No `api/` directory or application upload API route is present.
- `firebase.json` configures Firebase Hosting static content and a root-to-`index.html` rewrite only; it does not define a Functions deployment target or upload-service rewrite.
- No Cloudflare upload Worker source or Wrangler configuration is present in the repository tree.
- The existing external Worker source-availability note identifies the known Cloudflare Worker as the call/push notification Worker and confirms its implementation is not available in this repository. It must not be treated as a Cloudinary upload broker.
- Therefore, no authenticated server-side Cloudinary upload authorization path is currently verifiable in this repository.

### Security implications

The current browser-to-Cloudinary unsigned upload flow remains the active observed architecture. Client-side authentication state, MIME checks, file-size checks, folder names, and preset names do not independently authorize an upload or establish media ownership. The Cloudinary preset restrictions reduce some upload risks but do not prove the uploader is an authenticated GBD member.

### Recommended architecture (not implemented)

1. Add a dedicated authenticated upload broker, preferably a separate Cloudflare Worker or Firebase HTTPS function selected after environment and deployment constraints are confirmed.
2. Verify Firebase ID tokens server-side and derive the UID from the verified token; never accept a caller-supplied UID as proof of identity.
3. Accept a narrow purpose enum (profile, cover, business gallery, feed/community post, chat image, voice note, wallpaper) and enforce per-purpose resource type, MIME/format, byte limit, ownership, quota, and rate limits server-side.
4. Keep Cloudinary API secret exclusively in server-side secret storage. Return only narrowly scoped upload authorization or a server-mediated upload result.
5. Persist structured asset metadata (Cloudinary public ID, asset ID where available, resource type, format, bytes, owner UID, purpose, and creation time) in the authenticated app data model.
6. Define deletion/cleanup authorization and orphan cleanup before rollout.
7. Use separate test and production credentials/configuration; do not reuse production secrets in the isolated project.

### Decisions still required

- Choose the upload broker platform and confirm it can be operated within the user's cost/billing constraints.
- Confirm whether direct unsigned uploads will be disabled after migration, and define a controlled transition for existing assets.
- Confirm per-purpose maximum file sizes and accepted audio/image formats.
- Confirm how existing media records will be backfilled with ownership metadata, if needed.

### Safety boundary

Read-only repository inspection only. No source code, Firebase settings, Cloudinary settings, secrets, assets, database records, or production deployment were changed. No emulator, CLI, integration, or live upload tests were run. This is not a security approval.


## Stage 6 — Upload broker architecture and cost feasibility

Date: 2026-12-13
Scope: documentation review of Cloudflare Workers, Firebase ID-token verification, and Cloudinary signed uploads. No services or settings changed.

### Recommended design

Use a new, dedicated Cloudflare Worker as a narrow upload-signature broker. Keep the existing notification Worker separate. The browser obtains a Firebase ID token, requests an upload signature from the broker, and uploads the media directly to Cloudinary. The Worker should not proxy large media files unless a later requirement makes that necessary.

### Authentication and authorization

- Verify the Firebase ID token cryptographically using Google's published signing keys.
- Validate signature, key ID, expiration, issued-at time, audience equal to the isolated Firebase project ID, issuer equal to `https://securetoken.google.com/gbd-rebuild`, and non-empty subject UID.
- Derive UID only from the verified token; ignore caller-supplied UID values.
- Authorize a fixed purpose enum and fixed per-purpose parameter templates. Do not sign arbitrary client-provided Cloudinary parameters.
- Keep Cloudinary API secret in a Cloudflare Worker Secret, never in browser code, repository files, or plaintext Worker vars.
- Apply per-user and per-IP rate limits/quotas and restrict allowed resource types, formats, byte sizes, folders, and public-ID strategy.
- Return only the signature and required non-secret upload parameters. The client uploads directly to Cloudinary.
- Verify the Cloudinary upload response before persisting asset metadata; do not trust a client-supplied URL as proof of successful authorized upload.

### Cost and platform findings

Cloudflare's published Workers Free limits currently list 100,000 requests per day and 10 ms CPU time per invocation. The paid Workers plan has a $5 USD monthly minimum. A signature endpoint should be lightweight, but Firebase JWT verification and key handling must be measured against the Free CPU limit before choosing a production plan. Cloudflare documents encrypted per-Worker Secrets for sensitive values.

Firebase Authentication remains separate from Firebase Spark database/hosting billing; a custom Worker can verify Firebase ID tokens using Google's public signing keys without embedding a Firebase service-account private key in the app.

### Cloudinary upload model

Cloudinary supports signed Upload API requests. Signatures are generated on the server using the API secret; Cloudinary documents that signatures are time-limited (one hour). The Worker must sign only server-selected, validated parameters. Never implement a general-purpose endpoint that signs arbitrary parameters supplied by the browser.

### Important caveats / unresolved decisions

- Free-plan request and CPU limits are published ceilings, not proof that this workload will remain free. Test JWT verification and request handling under the actual Worker plan.
- Cloudinary account plan/usage, upload limits, and any relevant delivery/transform charges must be checked separately; this review does not establish that Cloudinary media storage or delivery is free.
- Confirm exact maximum bytes and allowed MIME/format for each purpose, including voice notes.
- Confirm whether the existing unsigned presets will be disabled, rotated, or temporarily retained during migration.
- Define how the Worker will verify business ownership and conversation membership where a purpose requires it. Token authentication alone is not authorization to upload to every business or conversation.
- Define safe handling of uploaded assets and orphan cleanup. Signature issuance alone does not prove the final upload succeeded.

### Sources reviewed

- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Worker Secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Firebase ID-token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- Cloudinary Upload API: https://cloudinary.com/documentation/image_upload_api_reference
- Cloudinary authentication signatures: https://cloudinary.com/documentation/authentication_signatures

### Stage 6 conclusion

A separate Cloudflare Worker signature broker is the preferred architecture to prototype, subject to a Free-plan CPU feasibility test and Cloudinary account-limit review. Do not implement or deploy it until those checks and purpose-specific authorization rules are defined.

### Safety boundary

Architecture research and audit documentation only. No code, Cloudflare Worker, secrets, Cloudinary settings, Firebase settings, production data, or deployment were changed. No runtime or load tests were run.


## Stage 7 — upload authorization matrix — 13 December 2026

This matrix records the limits visible in the inspected browser code and separates them from the controls a trusted upload service must enforce. Client-side values are current UX behavior, not server-side security limits. Where source did not establish a count or limit, the value is explicitly marked **not established** rather than guessed.

| Upload purpose | Current source-side constraint | Required authorization rule | Proposed trusted policy status |
|---|---|---|---|
| Member profile photo | JPG/PNG/WebP; max 5 MB per file | Authenticated UID; purpose fixed to member-profile; image resource only; one replacement slot; write only that UID's profile | Preserve 5 MB and formats; confirm server-side |
| Member cover photo | JPG/PNG/WebP; max 5 MB per file | Authenticated UID; purpose fixed to member-cover; one replacement slot; write only that UID's profile | Preserve 5 MB and formats; confirm server-side |
| Member gallery | JPG/PNG/WebP; max 5 MB per file | Authenticated UID; purpose fixed to member-gallery; enforce ownership and gallery count at write time | Per-file 5 MB visible; maximum gallery count not established in this audit |
| Business profile and cover | JPG/PNG/WebP; max 5 MB per file | Verify authenticated UID owns the target business record; purpose fixed to business-profile or business-cover | Preserve 5 MB and formats; confirm server-side |
| Business gallery/listing photos | JPG/PNG/WebP; max 5 MB each; up to 10 photos in inspected listing flows | Verify business ownership; enforce total count (existing + new) <= 10 atomically; purpose fixed to business-gallery | Preserve 10 total and 5 MB each; confirm server-side |
| Feed post photos | JPG/PNG/WebP; max 5 MB each; up to 4 photos per post | Authenticated UID; purpose fixed to feed-post; max 4 assets per post; bind assets to post author | Preserve 4 and 5 MB; confirm server-side |
| Business-post photos | JPG/PNG/WebP; max 5 MB each; up to 4 per post in inspected flow | Verify UID owns the business and can publish for it; bind assets to business/post | Preserve 4 and 5 MB; confirm server-side |
| Community post photo | JPG/PNG/WebP; max 5 MB; inspected composer uploads one image | Authenticated UID; purpose fixed to community-post; one image unless product requirements deliberately change | Preserve one and 5 MB; confirm server-side |
| Chat image | JPG/PNG/WebP; max 5 MB per file | Authenticated UID; verify caller is a participant in the target conversation; purpose fixed to chat-image | Preserve 5 MB and formats; confirm server-side |
| Chat wallpaper | Image input up to 15 MB before optional browser conversion; helper may upload converted image | Authenticated UID; verify conversation membership and decide whether wallpaper is shared or per-user before permitting write; image-only | 15 MB is only a pre-conversion client limit; final upload size/format behavior needs a deliberate canonical limit |
| Voice note | Audio MIME prefix; max 8 MB in chat helper; MediaRecorder preview also rejects >8 MB | Authenticated UID; verify conversation membership; purpose fixed to voice-note; audio resource only; explicit audio format allowlist; never accept arbitrary video | Preserve 8 MB provisionally; exact audio formats/resource type must be verified against Cloudinary before enabling |

### Authorization and data model rules applying to every purpose

1. The broker derives the UID exclusively from a verified Firebase ID token. It ignores any UID supplied in the request body.
2. The client selects only a fixed purpose enum. The broker maps each purpose to a fixed Cloudinary resource type, format allowlist, maximum byte count, folder template, and public-ID strategy. It does not sign arbitrary caller-supplied Cloudinary parameters.
3. Business uploads require a server-side ownership check against the business record. Chat images, voice notes, and wallpaper uploads require a server-side conversation-membership check. A valid Firebase token alone is not sufficient.
4. The broker enforces per-file bytes and per-user/purpose quotas. Multi-file limits (4 post photos, 10 business gallery photos) must also be enforced when the application record is written; a signature issued for one file cannot authorize unlimited uploads.
5. Each accepted upload is recorded with authenticated owner UID, purpose, Cloudinary public_id, resource_type, format, bytes, and creation time. Firestore stores a reference to this asset record rather than trusting a client-supplied URL as proof of ownership.
6. The server validates Cloudinary's returned upload details before the application accepts the asset reference. Deletion is a separate authenticated operation that verifies ownership and that no live record still references the asset.
7. Wallpaper scope remains a product/security decision: current code writes wallpaper through a conversation-oriented helper, while the audit previously found wallpaper stored on the shared conversation record. Decide shared-for-all-participants versus private-per-user before designing authorization and rules.

### Open items before implementation

- Confirm whether member-gallery count should be capped and choose a product limit; no count is asserted by this audit.
- Decide a canonical final wallpaper size and supported image formats after conversion. The existing 15 MB input check is not a trusted upload limit.
- Confirm the exact audio MIME/format set produced by supported mobile browsers and accepted by the Cloudinary voice resource configuration. The broad `audio/*` browser check is not an acceptable server allowlist.
- Decide whether each purpose receives a separate signed upload template or a smaller set of templates with equally strict server-enforced purpose rules.
- Design concurrency-safe quota/count enforcement so parallel upload requests cannot exceed the allowed count.

### Scope and verification

This stage documents source-derived limits and the authorization policy needed to enforce them. It does not implement a broker, alter presets, change application code, or deploy anything. No Cloudinary upload, Firebase emulator, browser, load, or runtime test was run. The proposed policies are design requirements, not evidence that current uploads are secure.


## Stage 8 — upload broker API contract and asset lifecycle — 13 December 2026

Status: design specification only. This section defines the narrow interface to implement after the outstanding authorization and policy decisions are resolved. It is not deployed code and does not create a live Worker.

### Design principles

- A dedicated upload Worker is separate from the existing call-notification Worker.
- Every endpoint is HTTPS-only and requires a Firebase ID token in the Authorization: Bearer header, except an optional health endpoint that reveals no configuration or secrets.
- The Worker verifies the token against the isolated Firebase project `gbd-rebuild`, derives the UID from the verified `sub`, and never accepts a caller-supplied UID as identity.
- The browser uploads bytes directly to Cloudinary. The Worker issues narrowly scoped authorization and later verifies the resulting asset; it does not relay media bytes.
- The Worker accepts a fixed purpose name and only the minimum target identifiers needed for authorization. It never accepts arbitrary Cloudinary upload parameters, arbitrary folders, arbitrary public IDs, or a caller-selected resource type.
- No Cloudinary API secret, Firebase service-account private key, or signing secret is returned to the browser.

### Endpoint A — issue one upload grant

`POST /v1/uploads/authorize`

Required request headers:
- `Authorization: Bearer <Firebase ID token>`
- `Content-Type: application/json`

Request body fields:
- `purpose`: required fixed enum, one of `member-profile`, `member-cover`, `member-gallery`, `business-profile`, `business-cover`, `business-gallery`, `feed-post`, `business-post`, `community-post`, `chat-image`, `chat-wallpaper`, `voice-note`.
- `targetId`: required only for a business, conversation, or already-created post target; must be validated against the authenticated UID and the purpose. Omit for personal profile purposes.
- `clientRequestId`: optional client-generated idempotency key; it is not an authorization credential.

The Worker must:
1. Verify the Firebase token and derive UID.
2. Validate the purpose enum and required/forbidden target fields.
3. Check account state and applicable upload restrictions.
4. For business purposes, verify the UID owns the named business and that its state permits the requested action.
5. For chat purposes, verify the UID is a current participant in the named conversation. For wallpaper, apply the explicitly selected shared-versus-private policy.
6. Enforce per-file byte/format policy, user/purpose quotas, request rate limits, and multi-file workflow limits. The requested file byte count and MIME hint may be used to reject early, but the actual Cloudinary response must be checked after upload.
7. Create a server-generated opaque grant ID and server-generated public ID/folder values. Store a short-lived pending grant bound to UID, purpose, target, allowed resource type, expected format policy, byte ceiling, exact public ID, expiry, and one-time state. The grant must not be reusable for a different purpose or target.
8. Generate a Cloudinary signature over only server-selected parameters, including timestamp and the exact server-generated public ID and any required fixed upload parameters. Never sign arbitrary client parameters.
9. Return only the grant ID, Cloudinary cloud name/API key, upload endpoint/resource type, timestamp, signature, exact public ID, and any fixed non-secret parameters Cloudinary requires. Do not return the API secret.

Illustrative success response (field names are a proposed contract, not current implementation):
```json
{
  "grantId": "opaque-one-time-grant",
  "cloudName": "xx3luuyj",
  "apiKey": "server-configured-public-api-key",
  "resourceType": "image",
  "uploadEndpoint": "https://api.cloudinary.com/v1_1/xx3luuyj/image/upload",
  "timestamp": 1797180000,
  "publicId": "server-generated-value",
  "signature": "server-generated-signature",
  "parameters": {}
}
```

The response must not include an API secret, Firebase service-account key, or unrestricted parameter-signing capability. The signature's validity window should be kept as short as Cloudinary's supported signature model and operational clock-skew needs allow; Cloudinary's documented signature lifetime and any stricter application grant expiry are separate controls.

### Endpoint B — verify and register a completed upload

`POST /v1/uploads/complete`

Required headers: same Firebase bearer token and JSON content type.

Request body:
- `grantId`: required opaque grant returned by authorize.
- `cloudinaryPublicId`: required, must exactly match the grant.
- `resourceType`, `format`, `bytes`, and `secureUrl`: client may send the upload response values as hints, but none are trusted without server-side verification.
- `assetId`: optional Cloudinary asset identifier if returned by the Upload API.

The Worker must:
1. Verify the same authenticated UID and load the pending grant.
2. Confirm the grant belongs to that UID, has not expired, has not been consumed, and matches the purpose and target.
3. Query Cloudinary server-to-server using its authenticated API to retrieve the asset details for the exact public ID and resource type. Do not treat browser-submitted response fields or URL as authoritative.
4. Compare the verified resource type, format, byte count, public ID, delivery URL/cloud path, and creation details with the grant's allowed policy. Reject unexpected or oversized assets.
5. Re-check that the target remains authorized (business ownership or conversation membership) before registration.
6. Atomically consume the one-time grant and create an asset metadata record. Store owner UID, purpose, target ID, Cloudinary asset ID/public ID, resource type, format, bytes, secure delivery URL, creation time, and lifecycle status.
7. Return an application asset ID and the verified delivery URL/metadata needed by the app. The app should persist the application asset ID as its reference, not use a client URL as proof of ownership.

A failed or abandoned upload leaves a pending grant until expiry. A cleanup process must reconcile expired grants and any Cloudinary asset created but never registered.

### Endpoint C — authenticated asset deletion

`DELETE /v1/assets/{assetId}`

The Worker must verify the Firebase token, load the registered asset metadata, and authorize deletion based on owner UID and purpose-specific ownership. For business assets, verify current business ownership or an authorized admin workflow. For chat assets, verify the deletion policy and conversation membership; message deletion and media deletion must not silently diverge from the agreed retention policy.

Before deleting from Cloudinary, check that the asset is not referenced by another active profile, business, post, message, or wallpaper record. Shared assets require explicit rules. Delete through Cloudinary's authenticated server API, then mark the metadata deleted (or retain a tombstone for audit). Never expose Cloudinary delete tokens or API secrets to the browser.

### Error contract

Use predictable JSON errors with an application code, safe message, and request ID. Do not return raw Cloudinary credentials, stack traces, token contents, or internal Worker configuration.

| HTTP status | Application code | Meaning |
|---|---|---|
| 400 | `INVALID_REQUEST` | Missing or malformed purpose/target/body |
| 401 | `UNAUTHENTICATED` | Missing, invalid, expired, or wrong-project Firebase token |
| 403 | `NOT_AUTHORIZED` | User does not own the business, belong to the conversation, or meet account policy |
| 404 | `GRANT_OR_ASSET_NOT_FOUND` | Unknown, expired, or unavailable grant/asset |
| 409 | `GRANT_ALREADY_USED` | Grant was already completed or consumed |
| 413 | `FILE_TOO_LARGE` | Requested or verified asset exceeds the purpose limit |
| 415 | `UNSUPPORTED_MEDIA` | Resource type or format is not allowed for the purpose |
| 429 | `RATE_LIMITED` | Rate or quota limit reached |
| 502/503 | `UPLOAD_PROVIDER_ERROR` | Cloudinary or required authorization data source unavailable |

The client should show a concise user-facing message and retain retry context only when safe. A retry must request a fresh grant; it must not replay a consumed grant.

### Data records and lifecycle states

Proposed application-side asset record:
- `assetId` (application-generated stable ID)
- `ownerUid`
- `purpose`
- `targetType` and `targetId` where applicable
- `cloudinaryAssetId`, `publicId`, `resourceType`, `format`, `bytes`
- `secureUrl`
- `status`: `pending`, `active`, `deletion_pending`, `deleted`, or `rejected`
- `createdAt`, `verifiedAt`, and optional `deletedAt`

The grant store and asset registry must support one-time consumption and concurrency-safe quota enforcement. A plain in-memory Worker variable is not durable and must not be used for grants, counters, or ownership records. Select a durable store only after confirming its consistency, cost, and access-control model. If Firestore is used, define the trusted access path and rules; if Cloudflare storage is used, define how the app and Firestore records remain consistent.

### Operational safeguards

- Restrict CORS to the actual GBD app origins; CORS is not authentication.
- Validate content using server-verified Cloudinary metadata and, where available, file signature/content inspection or moderation. MIME headers supplied by the browser are untrusted.
- Apply per-UID and per-IP throttles, per-purpose quotas, maximum pending grants, and abuse monitoring.
- Log request ID, UID, purpose, outcome, and safe provider error codes; never log bearer tokens, signatures, API secrets, or raw media.
- Keep test and production Cloudinary credentials, Worker deployments, and Firebase project audiences separate.
- Rotate the Cloudinary API secret if it has ever been exposed; no secret was found in the inspected application source.
- Do not disable existing unsigned presets until all app paths have migrated and a rollback plan is tested. Conversely, do not describe the current unsigned paths as protected by this proposed design.

### Decisions required before implementation

1. Select and approve the durable store for pending grants, asset metadata, quotas, and one-time consumption.
2. Confirm exact allowed audio formats and the Cloudinary resource type for voice notes.
3. Decide shared or per-user wallpaper ownership.
4. Decide member-gallery count and final wallpaper size/format limits.
5. Define how post IDs are created before photo upload, or use a draft-upload target that can be securely bound to the eventual post.
6. Define asset retention rules for deleted messages/posts, replaced profile photos, and business ownership changes.
7. Confirm Cloudinary API key/secret availability for the isolated test environment and verify plan/API limits before any live test.
8. Approve a test-only Worker and isolated Cloudinary credentials before implementation. Do not reuse production secrets.

### Scope and verification

Stage 8 adds an API and lifecycle design to the audit document only. No Worker source, application source, Cloudinary preset, Firebase rule/data, secret, or deployment was changed. No endpoint exists as a result of this document. No runtime, integration, load, or Cloudinary API test was performed.


## Stage 9 — durable storage decision and trade-off review — 13 December 2026

### Decision summary

**Recommended prototype: Cloudflare SQLite-backed Durable Objects for upload grants, one-time consumption, per-user quota counters, and the authoritative upload-asset registry. Keep Firestore as the application database for GBD profiles, businesses, posts, messages, and references to registered asset IDs. Do not use Workers KV as the authorization or quota source of truth.**

This is a design recommendation for a test-only prototype, not an implementation approval. It is intended to avoid introducing a Firebase service-account private key into the Worker while giving the upload broker strongly consistent, transactional storage for grant consumption and counters. It does not remove the need to securely verify business ownership and conversation membership against the isolated Firestore project.

### Storage option comparison

| Option | Strengths | Risks / limitations | Assessment |
|---|---|---|---|
| Cloudflare Workers KV | Available on Free and Paid; simple binding; good for cached/configuration reads | Eventually consistent; writes limited to 1 write/second per key; unsuitable for atomic grant consumption or race-safe quotas | **Do not use** for grants, counters, ownership, or asset lifecycle truth |
| SQLite-backed Durable Objects | Available on Workers Free and Paid; strongly consistent, transactional per object; supports SQL; suitable for atomic state transitions | State is private to each object; design routing/sharding carefully; Free tier has daily request/read/write/storage ceilings; app cannot query it directly like Firestore | **Preferred for broker-owned state** |
| Firestore in isolated Firebase project | Already the GBD application database; app can reference assets; free daily quotas exist | Worker needs a secure server-side write path; privileged service-account credential management increases risk; Firestore free-tier limits apply; transaction/rules design still required | **Keep for app data and app-visible references; do not make it the only grant lock without a secure Worker access design** |
| Cloudflare D1 | SQL database with Worker bindings; suitable for relational records and cross-request queries | D1 transaction and consistency design differs from a single Durable Object; adds another database and operational surface | Not selected for the initial broker prototype |

### Proposed data ownership split

**SQLite-backed Durable Objects — trusted broker state**
- Pending upload grants: opaque grant ID, UID, purpose, target ID, fixed public ID, resource type, expected policy, expiry, and state.
- One-time grant consumption and duplicate-completion prevention.
- Per-UID/per-purpose quota counters and active pending-grant limits, updated transactionally.
- Verified asset registry: application asset ID, UID, purpose, target, Cloudinary asset ID/public ID, resource type, format, bytes, secure URL, timestamps, and lifecycle status.
- Cleanup/reconciliation records for expired grants and orphaned Cloudinary uploads.

**Firestore — GBD application state**
- Existing business, member, post, conversation, and message records remain the application-facing data.
- Application records should store stable `assetId` references returned by the broker, rather than treating arbitrary Cloudinary URLs as proof of ownership.
- The Worker must perform trusted authorization checks for business ownership and conversation membership. The exact secure Firestore read path must be designed and tested before implementation.
- A consistency/reconciliation rule is required for the case where the broker registers an asset but the corresponding app record write fails. The asset must remain pending/unattached until a safe retry or cleanup process resolves it.

### Important authorization boundary

A Durable Object is not a replacement for Firebase authorization. It can atomically manage broker state, but it cannot independently know whether a user currently owns a business or belongs to a conversation unless the Worker checks the isolated Firestore data or receives an equally trustworthy authorization result. Do not trust client-supplied owner IDs, conversation participant lists, or business status.

The inspected repository did not expose a root `firestore.rules` file through the attempted branch file lookup, and the full effective deployed Firestore rules were not established in this stage. Therefore, no claim is made that the current Firestore rules permit or safely constrain the Worker’s required reads. The secure authorization read path remains a blocker.

### Cost and free-tier notes

- Cloudflare's current Durable Objects documentation says SQLite-backed Durable Objects are available on Workers Free and Paid plans. The published Free allowances include 100,000 requests/day, 5 million SQL row reads/day, 100,000 SQL row writes/day, and 5 GB total SQLite storage; exceeding a Free limit causes further operations of that type to fail until the daily reset. These are account-level ceilings, not a guarantee of unlimited free use.
- Cloudflare documents strongly consistent, transactional storage for SQLite-backed Durable Objects. This is the key reason it is preferred over Workers KV for one-time grants and quota enforcement.
- Cloudflare Workers KV is eventually consistent and is not recommended for data requiring atomic read/write transactions.
- Firestore's published free quota for one qualifying database is 1 GiB stored, 50,000 document reads/day, 20,000 writes/day, 20,000 deletes/day, and 10 GiB monthly outbound transfer. TTL deletes, backups, point-in-time recovery, restore, and clone operations are not included in the free quota and require billing.
- This review does not estimate Cloudinary storage/delivery costs, Cloudflare overage costs, Firebase usage beyond free quotas, or currency conversion/tax.

### Implementation rules for the prototype

1. Use one SQLite-backed Durable Object class with a documented object-ID partition strategy. Do not create a single hot object for every user if it becomes a throughput bottleneck; shard by stable UID-derived object IDs and define how cross-user/shared targets are authorized.
2. Make grant state transitions atomic: `pending -> consumed` or `pending -> expired/rejected`. Two simultaneous completion requests must not register the same grant twice.
3. Make quota increments and releases transactional and idempotent. A retry with the same client request ID must not double-count or issue unlimited grants.
4. Use a unique constraint for grant IDs and asset IDs, and index owner UID, purpose, target, status, and expiry for lookup/cleanup.
5. Keep pending grant expiry short and run cleanup/reconciliation using Durable Object alarms or a bounded scheduled process. Do not rely on Firestore TTL for security-critical expiry.
6. Store only media metadata in the Durable Object. Never store uploaded media bytes, Firebase bearer tokens, Cloudinary API secrets, or signing secrets in the database.
7. Keep the Cloudinary API secret in a Worker Secret. Keep any Firebase privileged credential out of the prototype unless a documented alternative cannot meet the authorization requirements; if a service-account credential becomes necessary, scope it to the minimum project/permissions and document rotation and compromise response.
8. Add reconciliation for both failure directions: asset registered by broker but app record write fails; app record points to an asset that was later rejected/deleted. Never silently orphan or reassign assets across users.
9. Enforce a fail-closed behavior: if Durable Object storage or the Firestore authorization check is unavailable, do not issue a grant or accept completion.
10. Set and test spending limits/alerts where available, and monitor Free-plan request, row-read, row-write, and storage ceilings.

### Remaining blockers / decisions

- Design and verify the Worker’s secure Firestore authorization read path for business ownership and conversation membership. Full deployed rules and current schema must be established first.
- Confirm whether the Worker may use user-token-scoped Firestore REST reads (subject to rules) or whether a narrowly scoped privileged service credential is required. Do not assume either path works until tested against the isolated project.
- Define the Durable Object partition strategy and atomic quota schema, including shared conversation wallpaper semantics.
- Confirm Cloudflare account eligibility for SQLite-backed Durable Objects and current Free plan limits in the actual account before implementation.
- Define reconciliation and retention rules for replaced profile images, deleted posts/messages, business transfers, and orphaned uploads.
- Confirm Cloudinary Admin API availability and account limits for server-side asset verification and deletion.

### Sources reviewed

- Cloudflare Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/
- Cloudflare SQLite-backed Durable Object storage: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- Cloudflare Workers KV consistency: https://developers.cloudflare.com/kv/reference/faq/
- Cloudflare storage product guidance: https://developers.cloudflare.com/workers/platform/storage-options/
- Firestore quotas and free usage: https://firebase.google.com/docs/firestore/quotas
- Firestore pricing: https://firebase.google.com/docs/firestore/pricing

### Stage 9 conclusion

Use SQLite-backed Durable Objects as the broker's transactional source of truth for grants, quotas, and asset lifecycle. Keep Firestore as the GBD app database and store broker-issued asset IDs in app records. Do not use Workers KV for security-critical grant or quota state. The unresolved Firestore authorization path is a hard blocker: no broker implementation should begin until ownership and membership checks can be proven against the isolated project.

### Scope and verification

Stage 9 updates this audit document only. No Durable Object, D1 database, KV namespace, Firestore collection/rule, Worker secret, Cloudinary setting, application code, or deployment was created or changed. No live billing/account eligibility check, emulator test, transaction test, concurrency test, or runtime test was performed.


## Stage 10 — final security review and implementation-readiness gate — 13 December 2026

### Executive decision

**Status: NOT READY for implementation or production rollout.**

The audit has established the current browser-upload exposure, a purpose-specific authorization matrix, a proposed signature-broker API, and a candidate durable-storage design. It has not established that the isolated Firebase authorization model, Cloudflare account limits, Cloudinary account capabilities, or end-to-end upload lifecycle work in practice.

The preferred design remains:
- Dedicated Cloudflare Worker for upload authorization and asset lifecycle.
- Firebase ID-token authentication against the isolated project.
- SQLite-backed Durable Objects for broker-owned grants, one-time consumption, quotas, and asset metadata.
- Firestore for GBD application records and authorization facts, subject to a proven secure Worker read path.
- Direct browser-to-Cloudinary transfer using narrowly scoped signed uploads.
- No media proxying through the Worker by default.

This is a design recommendation, not a security certification.

### Readiness checklist

| Area | Required evidence before implementation/rollout | Current status |
|---|---|---|
| Isolated project identity | Confirm every token, audience, issuer, API request, and data read targets `gbd-rebuild`, never production | Configuration recorded; end-to-end token verification not tested |
| Firebase authentication | Verify ID-token signature, key ID, issuer, audience, expiry, issued-at, and UID; reject wrong-project and revoked/disabled accounts as required | Design documented; implementation/test absent |
| Firestore authorization | Obtain the actual isolated Firestore rules and canonical schemas; prove trusted reads for business owner and conversation participant checks | **BLOCKER — not established** |
| Business permissions | Define permitted business states and ownership-transfer behavior; test non-owner, former owner, pending, rejected, and deleted business cases | **BLOCKER — policy/tests absent** |
| Conversation permissions | Define participant membership, blocked/deleted account behavior, removed participants, and wallpaper scope; test non-members and former members | **BLOCKER — policy/tests absent** |
| Purpose policy | Approve image/audio formats, byte ceilings, gallery counts, post limits, wallpaper behavior, and resource types for every purpose | Partly derived from current client code; decisions remain |
| Signature safety | Sign only server-generated, fixed parameters; bind each short-lived grant to UID, purpose, target, resource type, exact public ID, and one-time state | Contract documented; no code or test |
| Durable state | Confirm actual account eligibility and limits; implement atomic grant consumption, quota updates, expiry, and unique constraints | Candidate SQLite Durable Object design only |
| Cloudinary verification | Confirm isolated API key/secret availability, Admin API access, resource types, account plan/limits, and server-side verification/deletion behavior | **BLOCKER — not tested** |
| Asset registration | Verify Cloudinary response server-to-server; create authoritative asset metadata; bind app record to asset ID; reconcile partial failures | Contract documented; no implementation |
| Deletion and retention | Approve retention behavior for replaced photos, deleted posts/messages, business transfers, shared wallpapers, and orphaned uploads | **BLOCKER — product policy absent** |
| Existing unsigned presets | Inventory all callers, migrate every flow, test rollback, then disable or restrict unsigned presets | Existing callers identified; migration not started |
| Abuse prevention | Test per-UID/IP throttles, per-purpose quotas, pending-grant caps, replay resistance, and upload floods | Requirements documented; not tested |
| Operational security | Configure secret storage, least privilege, CORS allowlist, safe logs, alerting, rotation, and incident response | Requirements documented; not configured |
| Cost/limits | Confirm actual Cloudflare plan and Durable Object allowances, Worker CPU budget, Firestore usage, and Cloudinary storage/delivery charges | Published limits reviewed in prior stage; account-specific costs/limits not verified |
| Quality assurance | Unit, emulator, integration, concurrency, mobile-browser, failure-recovery, and security tests pass on isolated test resources | **BLOCKER — no tests run** |
| Deployment safety | Test-only Worker and isolated Cloudinary credentials; explicit approval before production credentials, preset migration, or deployment | Not started; production untouched |

### Mandatory negative tests

Before a test release can be considered, the implementation must demonstrate that it rejects:

1. Missing, malformed, expired, wrong-audience, wrong-issuer, and invalid-signature Firebase tokens.
2. Caller-supplied UID that differs from the token UID; UID must never be an authorization input.
3. Unknown purpose, extra Cloudinary parameters, arbitrary folder/public ID, unexpected resource type, and disallowed formats.
4. A user uploading to a business they do not own, a business whose state disallows editing, or a business after ownership changes.
5. A non-member or removed participant requesting chat media or wallpaper authorization.
6. Oversized files, too many gallery/post assets, quota exhaustion, and parallel requests attempting to exceed a count.
7. Reuse, replay, expiry, or cross-purpose/cross-target use of a grant.
8. Forged completion payloads, mismatched public IDs, unverified delivery URLs, unexpected Cloudinary resource types, and assets whose verified byte count exceeds policy.
9. Duplicate completion calls and concurrent completion calls for the same grant.
10. Unauthorized deletion, deletion of a shared/referenced asset, and attempts to delete another user's media.
11. Firestore, Durable Object, or Cloudinary outages; all authorization and registration paths must fail closed.
12. Partial failures where Cloudinary accepts an upload but registration fails, or registration succeeds but the app record write fails; reconciliation must recover safely without cross-user reassignment.

### Implementation sequence after explicit approval

1. Resolve and document the isolated Firestore rules/schema and secure ownership/membership read path.
2. Approve the final purpose policy, including wallpaper scope and audio formats.
3. Verify Cloudflare Durable Object eligibility/limits and Cloudinary test credentials/API access.
4. Build a test-only Worker and storage schema on the isolated branch; do not touch the existing notification Worker.
5. Add automated unit tests for token validation, purpose mapping, grant binding, quota transactions, and authorization denial cases.
6. Integrate one low-risk image purpose first, using isolated Cloudinary credentials; verify completion and asset metadata server-to-server.
7. Add remaining purposes incrementally, then deletion, reconciliation, quotas, rate limiting, and monitoring.
8. Migrate each browser upload flow away from unsigned uploads; test every flow and rollback.
9. Only after test evidence and a separate explicit approval, plan production credential setup and rollout. Do not deploy or disable existing presets as part of this audit.

### Final audit findings

- The existing app uses browser-direct unsigned Cloudinary uploads in multiple areas and reuses the business photo preset for voice-note uploads.
- Browser MIME, file-size, folder, and count checks improve user experience but are not security boundaries.
- No authenticated upload-signature broker was found in the inspected repository paths.
- The repository did not establish a deployable upload backend or a verified Firestore authorization read path for the required ownership and membership checks.
- The recommended broker and storage architecture is technically plausible, but account-specific feasibility and runtime behavior remain unverified.
- No application source, Firebase rules/data, Cloudflare Worker, Durable Object, KV namespace, Cloudinary preset, credential, media asset, or production deployment was changed during Stages 2–10.

### Final status

**Audit documentation complete for Stages 2–10. Implementation readiness: blocked.** The next work should not be another Cloudinary dashboard review. The highest-value next step is to establish the isolated Firestore rules and canonical business/conversation schemas, then design and test the Worker authorization read path. Do not begin coding the upload broker until that blocker is resolved and the user explicitly approves implementation.

### Scope and verification

Stage 10 adds the final readiness decision and test gate to the audit file. This is documentation-only. No code, service, database, credential, preset, asset, or deployment was changed. No unit, emulator, integration, concurrency, browser, mobile, or live upload test was run. No production change was made.
