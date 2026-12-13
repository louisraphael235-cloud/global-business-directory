# Firestore compatibility audit — review branch

**Branch:** gbd-global-social-rebuild-dec13  
**Status:** inspection only; no application or Firebase rules changes made in this step.  
**Source:** rules text supplied by the project owner in chat, compared with current branch source.

## Critical finding

The supplied Firestore rules are a small profile/posts/messages prototype and do not match the current GBD application's document contracts. Applying them as-is will deny multiple existing operations. Do not publish these rules or add Global Reach fields until the schema and access model are reconciled.

## Confirmed mismatches

### 1. Account and profile writes

- `account.html` writes `users/{uid}` using fields including `displayName`, `role`, `email`, profile data, and timestamps. The supplied `users` create/update allowlists require `fullName`, `username`, `photoURL`, `bio`, and `coverPhotoURL`, and reject extra keys.
- `account.html` creates/updates `publicProfiles/{uid}` with `userId`, `displayName`, `profilePhoto`, `coverPhoto`, `bio`, `username`, and timestamps. The supplied public-profile allowlist requires a different set of keys.
- `settings.js` saves `displayName`, `preferences.theme`, `preferences.profileVisible`, and `preferences.sounds` to `users/{uid}`. These writes are incompatible with the supplied strict `users` allowlist.
- `member.html` updates user profile fields and syncs the public profile using `userId`, `displayName`, `profilePhoto`, and `coverPhoto`, which do not match the supplied public-profile schema.

### 2. Feed posts

- `home.html` creates post documents with `authorId`, `authorName`, `authorPhoto`, `text`, `city`, `country`, `area`, `location`, `images`, `likes`, and `createdAt`.
- The supplied rules require `authorUid`, `authorUsername`, `authorPhotoURL`, `photos`, `createdAt`, and `updatedAt`, and reject the existing fields. The current create operation therefore does not match.
- The supplied update rule permits only `text` and `updatedAt`, but the current feed updates the `likes` array on the post document. That like operation is denied by these rules.
- The feed renders ownership and online status using `authorId`, so renaming fields requires a coordinated UI/data migration, not just a rules edit.

### 3. Comments, likes, reposts, reports

- Current comments are written with `authorId`, `authorName`, and `authorPhoto`; the supplied comment rules require `authorUid`, `authorUsername`, and `authorPhotoURL`.
- Current likes are stored as an array on the post document, while the supplied rules define a `likes/{userId}` subcollection. These are different data models.
- Current reposts use a `reposts/{uid}` subcollection, which has no explicit match rule in the supplied rules and is denied by the final default-deny rule.
- The current feed includes post reporting; the supplied rules do not include the corresponding report collection policy.

### 4. Messaging

- Current GBD messaging is substantially more extensive than the supplied rules' simple message shape. The rules allow only `senderId`, `text`, and `createdAt`, and prohibit message updates/deletes and conversation updates.
- The current messaging code uses conversation metadata, receipts, media/voice notes, forwarding, edits/deletes, call events, and other participant-specific actions. Those cannot work under this minimal policy.
- Do not loosen message permissions broadly. Each operation needs a narrowly validated policy tied to authenticated conversation participants.

## Global Reach design implications

The desired setting is a **feed-ranking preference**, not a privacy restriction:
- Store a member's preferred reach country in a deliberate preference field, not as a substitute for their actual location.
- Keep post location/country separate from the author's preferred audience country.
- A member choosing UK or US should prioritise relevant posts to that country, while the mixed feed continues to include international content. It cannot guarantee that people in the selected country will see a post.
- Before adding a preference field, reconcile the `users` schema so legitimate settings updates are allowed without opening arbitrary profile fields.
- Before ranking can work, define a safe feed data/query strategy and the required indexes. Avoid changing the existing feed's order or query until this is designed and tested.

## Safe next sequence

1. Treat the supplied rules as a rules baseline, not as a compatible release ruleset.
2. Inventory every Firestore collection and write path used by GBD pages and modules.
3. Define canonical document schemas for users, public profiles, posts, comments, likes/reposts/reports, conversations, messages, calls and settings.
4. Prepare a complete ruleset preserving participant ownership and admin restrictions; do not add broad allow rules.
5. Add emulator tests for allowed and denied operations.
6. Align application code and rules together on this isolated branch; run static checks and review the diff.
7. Only after explicit owner approval consider production rules publication or hosting deployment.

## Release boundary

No Firestore rules have been changed or published. No live Firebase changes or website deployments have been made. The work remains isolated to the GitHub review branch.