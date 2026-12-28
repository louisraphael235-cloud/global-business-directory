# GBD Stories — implementation contract (review only)

**Approval:** The project owner approved the Stories specification for implementation on the isolated review branch.
**Status:** Technical preparation only. No Stories UI, uploads, Firestore reads/writes, rules, or production configuration have been deployed.
**Release boundary:** Production remains untouched. Do not merge or deploy this work without separate release approval.

## 1. Existing integration findings

- The review branch has no Stories page or Stories code in `home.html`, `member.html`, or `social.css`.
- `.firebaserc` currently maps the default Firebase project to `global-business-director-7b2ee`.
- The current `home.html` Firebase configuration also initializes `global-business-director-7b2ee`.
- The owner has separately identified the newer Firebase project as `gbd-rebuild`. The repository target and the newer project therefore do not currently agree.
- `firebase.json` has no `firestore.rules` mapping. The repository tree contains no Firestore rules source file. The current Firestore rules have been supplied in chat, but the exact live rules baseline must be confirmed before a new collection is authorized.
- Existing post photo uploads use the Cloudinary unsigned preset `gbd_business_photos` and the posts folder. This does not establish that the preset permits video uploads or is suitable for Stories. Reuse is not approved.
- The review branch has not verified a dedicated Stories media preset, maximum video size/duration, or retention/deletion policy.

## 2. Proposed Firestore schema

Collection: `stories`

Each story document:
- `ownerUid`: authenticated owner UID
- `ownerName`: display name snapshot
- `ownerPhoto`: validated HTTPS Cloudinary URL or empty string
- `mediaType`: `image` or `video`
- `mediaUrl`: validated HTTPS Cloudinary URL
- `thumbnailUrl`: optional validated HTTPS Cloudinary URL for video preview
- `caption`: bounded string
- `privacy`: `public`, `followers`, `selected`, or `onlyMe`
- `allowedViewerUids`: bounded UID list for selected privacy only
- `createdAt`: server timestamp
- `expiresAt`: server timestamp exactly 24 hours after creation, computed by trusted server or validated backend
- `status`: `active` or `deleted`

Subcollection: `stories/{storyId}/views/{viewerUid}`
- `viewerUid`
- `viewedAt`

View documents are deterministic by viewer UID so repeat views update the timestamp rather than create duplicates.

## 3. Access-control contract

- A member can create a story only with `ownerUid == request.auth.uid`.
- Only the owner can edit or delete their story.
- Story viewers must pass the story's privacy check before reading the story or its media metadata.
- `followers` requires a valid follow relationship from viewer to owner.
- `selected` requires the viewer UID to be in `allowedViewerUids`.
- `onlyMe` permits only the owner.
- Expired or deleted stories are not readable in the client experience.
- A viewer can create/update only their own view record, and only after being authorized to read the story.
- Clients cannot set or extend `createdAt` or `expiresAt` arbitrarily.
- Media URLs must be HTTPS and restricted to the approved Cloudinary account; file type, size and duration must be checked server-side or by a trusted upload policy.
- Story deletion must remove or schedule removal of associated media; deleting a Firestore document alone does not delete its Cloudinary asset.

These are requirements, not deployed rules. The exact Firestore rule syntax must be tested in the Firebase Emulator against the complete confirmed live rules baseline.

## 4. Expiry and cleanup

- The client excludes stories whose `expiresAt <= now` from every story rail and viewer query.
- Firestore TTL may be configured on `expiresAt` for eventual document cleanup, but TTL is not immediate and is not the visibility control.
- Cloudinary media cleanup needs a trusted server-side deletion workflow. Never expose an unrestricted Cloudinary API secret in browser code.
- Story views should be retained only as long as the story record is retained, subject to the product's privacy/retention policy.

## 5. UI work sequence

1. Add a compact Stories rail to the home feed: My Story first, followed by eligible member stories.
2. Add a full-screen viewer with progress bars, previous/next navigation, pause/resume, owner menu, and reply affordance.
3. Add the create flow for photo/video, caption, audience selector, preview, and upload progress.
4. Add owner-only viewers list and delete action.
5. Add empty, loading, upload-progress, expired, privacy-blocked, and error states.
6. Keep controls accessible, with at least 44px touch targets and reduced-motion support.

## 6. Required verification

- Two-account privacy matrix for public, followers, selected, and only-me.
- Owner-only edit/delete and viewer-list authorization.
- Unauthenticated read/write denial.
- Expiry boundary behavior, including client clock skew.
- Image and video MIME/size/duration limits.
- Upload cancellation and retry without duplicate story documents.
- Viewer record idempotency.
- Media cleanup after delete and expiry.
- Mobile portrait and desktop layout; keyboard and screen-reader checks.
- Existing feed, profile, authentication, and navigation regression checks.

## 7. Blocking decisions before executable integration

1. Confirm whether this review branch should target `gbd-rebuild` or the legacy `global-business-director-7b2ee`. Do not silently switch Firebase projects.
2. Confirm the exact current Firestore rules baseline to extend, and add a review-only rules file plus emulator tests. No rules are published by this document.
3. Confirm or create a dedicated Cloudinary Stories upload policy/preset, including video support and size/duration limits. Do not reuse the post preset by assumption.
4. Confirm whether the selected-people audience is limited to a maximum number of UIDs, to keep rules and reads bounded.

## Current checkpoint

The owner-approved Stories design has been translated into a data, security, media, expiry, UI and test contract. The implementation is not yet active because the repository's Firebase project target conflicts with the newer project identified by the owner, the repository has no Firestore rules source/mapping, and the Stories upload policy is unverified. Do not add client writes or deploy until these are resolved.
