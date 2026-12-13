# GBD canonical data model proposal — compatibility-first

**Branch:** `gbd-global-social-rebuild-dec13`  
**Status:** design proposal only; not implemented.  
**Principle:** keep the field names the current GBD app already reads and writes where practical. Do not force a destructive rename of existing documents merely to match the older rules draft.

## 1. Member documents

### Private `users/{uid}`
Keep existing app fields such as:
- `uid`, `email`, `displayName`, `role`, `createdAt`, `updatedAt`
- `profilePhoto`, `coverPhoto`, `photos`, `bio`, `username`
- `preferences` as a controlled map for appearance, privacy, notification and reach choices
- `blockedUsers` as a bounded list or migrate to a dedicated relationship collection if it grows

Do not allow arbitrary clients to set privileged fields such as `role`, admin status, account controls or verification flags. Profile updates should use field-diff validation and only permit a member to edit their own approved fields.

### Public `publicProfiles/{uid}`
Keep only fields intended for public display/discovery, using the current app's names:
- `userId`, `username`, `displayName`, `profilePhoto`, `coverPhoto`, `bio`, `updatedAt`
- public verification fields must be written only by an authorized admin process, never by the profile owner
- do not expose email, private preferences, blocked users or account-control data

## 2. Global Reach preference

Store the member's selected feed preference under:
`users/{uid}.preferences.reachCountry`

Suggested values:
- `worldwide` (default)
- ISO 3166-1 alpha-2 country code, e.g. `GB`, `US`, `NG`

This preference is not the member's physical location, not a post location, and not a privacy/audience setting. The user can change it in Settings. It only influences feed ranking.

## 3. Main mixed-feed post document

Keep the field names currently used by `home.html`:
- `authorId`, `authorName`, `authorPhoto`
- `authorType` (member/business), `businessId` where applicable
- `text`, `images`
- `area`, `city`, `country` (actual location attached to the post)
- `createdAt`, `updatedAt`, optional `editedAt`
- `likes` only if retaining the current array model; enforce limits or migrate to per-user like documents before scale
- future `audience` field must be explicitly defined (e.g. public/members/followers) and validated separately

Do not store the author's reach preference on every post as though it were the post's actual location. The selected audience country is read from the viewer's private preferences and compared with post location/ranking signals.

## 4. Mixed feed behaviour

Initial compatible behaviour proposal:
1. Load a bounded recent candidate window using the existing chronological `createdAt` order.
2. Rank candidates in memory for the signed-in viewer: posts from the preferred country get a ranking boost; other countries remain eligible.
3. Keep a deliberate mix of local, preferred-country and worldwide content, so the feed does not become a hard country filter.
4. Keep chronological order as a tie-breaker and retain pagination safeguards.
5. If preference is `worldwide`, use the current chronological feed.
6. Do not promise that selecting a country guarantees any specific person will see a post.

Before scaling beyond an initial candidate window, design server-side ranking or a materialized feed strategy; client-only ranking across arbitrary pages can produce uneven results and expensive reads.

## 5. Other collections needing explicit policy

The app currently uses:
- `businesses`
- `reviews`
- `follows`
- `communityPosts`, `communityReports`
- `posts/{postId}/comments`, `posts/{postId}/reposts`
- `conversations`, `conversations/{id}/messages`
- `calls`, `calls/{id}/signaling`
- `reports`, `supportReports`, `accountControls`, `adminActivity`

Each collection needs a specific policy. In particular:
- business owner writes must be limited to the verified owner and allowed fields; approval and verification are admin-only
- reviews should have authenticated authorship, one-review-per-user/business policy if intended, and admin moderation controls
- follows must enforce the signed-in follower identity
- post reports must be create-only for the reporter and readable only by authorized moderators
- conversation and call operations must validate membership/participant identity for every read/write, including nested signaling
- account controls and admin activity must not be writable by ordinary members
- support report creation should be scoped to the submitting user; admin review/reply is admin-only

## 6. Migration and release rules

- No bulk rename or deletion of existing user/post documents.
- Support existing legacy fields during a controlled transition where needed.
- Update application and rules together, then run Firestore Emulator tests for both allowed and denied cases.
- Verify composite indexes and real query behaviour.
- Keep changes on the review branch until the owner explicitly approves any production action.
- Do not deploy or publish Firebase rules without explicit approval.

## Decision to confirm before implementation

Use the current application's existing field names as the canonical compatibility baseline, then tighten the rules around those fields, rather than renaming existing GBD data to match the older supplied rules draft.