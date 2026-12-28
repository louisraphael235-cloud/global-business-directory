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


## 8. Corrected Facebook-style GBD design with Instagram-inspired media components

**Important design boundary confirmed by the owner:** GBD must NOT become an Instagram clone. Keep the overall GBD/Facebook-style home feed, navigation, composer, Story rail, Story viewer, profiles, and general page layout. Borrow Instagram-inspired presentation only for (a) feed photo structure, (b) feed video structure, and (c) the Like, Comment, and Share action presentation.

### Home feed and Stories — Facebook-style
- Keep the familiar Facebook-style feed: GBD header/navigation, composer, horizontal Stories row, then normal member posts.
- Stories appear in the familiar Facebook-style cards/tiles/row. The member's own Story appears first as an Add Story tile; other eligible members follow.
- Tapping a Story opens a Facebook-style Story viewer with account identity, progress, close/next navigation, reply/reaction controls, and owner options/viewer list.
- Stories remain a distinct feature from feed posts. Do not apply Instagram's profile/feed styling to the rest of GBD.
- Story media uses a vertical 9:16 canvas (recommended source size 1080 × 1920 px), preserves its aspect ratio, and never stretches. This media dimension does not change the Facebook-style Story interaction design.

### Feed photos — Instagram-inspired media structure only
- Portrait photos: 4:5 display ratio (recommended source size 1080 × 1350 px).
- Square photos: 1:1 (1080 × 1080 px).
- Landscape photos: 1.91:1 (1080 × 566 px).
- Preserve the original aspect ratio; never stretch media. Avoid cropping faces or important content. If a deliberate crop is offered, show a crop preview before publishing.
- For a multi-photo post, show one large photo at a time in a swipeable carousel, with a clear position counter such as 1/15. Support up to 15 photos in one post, with rearranging/removing photos in the composer before publishing.
- Tapping the photo opens a larger viewer. Like, Comment, and Share belong to the post as a whole, not separately to each carousel photo.
- Keep GBD's existing Facebook-style post header, caption, spacing, navigation, and surrounding feed layout.

### Feed videos — Instagram-inspired media structure only
- Preserve the video's original aspect ratio and never stretch it. Support portrait 4:5, square 1:1, and vertical 9:16 source/display ratios as appropriate.
- Provide clear play/pause, sound, progress, duration, and fullscreen controls. Do not autoplay with sound.
- Keep the video inside the existing Facebook-style GBD post card and retain the normal post header and caption.
- The user's broader attachment target is up to 5 videos per post; confirm final file size and duration caps against the trusted upload provider before enabling uploads.

### Like, Comment, and Share — limited presentation change
- Use the clean, compact Instagram-inspired Like, Comment, and Share row and familiar interaction feedback.
- Keep the counts and existing GBD post context visible. Comments open in a readable thread with replies and reactions.
- Do not replace GBD's overall Facebook-style post card or navigation with Instagram's interface.

### Verified current home-feed implementation limits (review branch)
- Current composer accepts up to **4 photos**, JPG/PNG/WebP, **5 MB per photo**.
- Current composer does not accept video.
- Current feed renderer limits galleries to 4 images and uses fixed-height cropped thumbnails (`object-fit: cover`), which does not yet meet the approved carousel/preserve-ratio requirement.
- The implementation target is **up to 15 photos** and **up to 5 videos** per post, subject to a verified media-provider policy and agreed file-size/duration limits. Do not silently reuse the current 4-photo/5-MB image-only configuration for video or Stories.
- Recommended pixel dimensions are display/source guidance, not file-size limits.

This section records the owner's correction and updates the review specification only. It does not change the live feed, upload validation, media provider, Firestore schema, or production.
