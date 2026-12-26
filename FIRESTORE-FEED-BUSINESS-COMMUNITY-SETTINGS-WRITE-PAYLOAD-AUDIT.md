# Firestore Write-Payload Audit: Feed, Business, Community and Account Settings

**Audit branch:** `review/education-autocomplete-only`  
**Source branch reviewed:** `rebuild/gbd-clean-start`  
**Scope:** Static client-source inspection only. No application code or Firestore rules changed. This is not a production-rules validation.

## Confirmed write surfaces

| Surface | Document path | Client write shape / behavior |
|---|---|---|
| Personal feed follow | `follows/{followerUid}_user_{targetUid}` | Creates `followerId`, `targetId`, `targetType: "user"`, `createdAt`; deletes to unfollow. |
| Feed post edit/delete | `posts/{postId}` | Owner updates `text`, `edited`, `editedAt`; owner deletes post. |
| Save post | `posts/{postId}` | Updates `savedBy` using arrayUnion/arrayRemove. This is a shared post-document mutation, not a separate private favorite record. |
| Like post | `posts/{postId}` | Updates `likes` using arrayUnion/arrayRemove. |
| Report feed post | `communityReports/{autoId}` | Creates `postId`, `postOwnerId`, `reporterId`, `reporterName`, `reason`, `status: "pending"`, `createdAt`. |
| Comment | `posts/{postId}/comments/{autoId}` | Creates `authorId`, `authorName`, `authorPhoto`, `text`, `createdAt`. |
| Repost | `posts/{postId}/reposts/{uid}` | Creates `authorId`, `authorName`, `createdAt`; deletes the same member's repost. |
| Business follow | `follows/{followerUid}_business_{businessId}` | Creates `followerId`, `targetId`, `targetType: "business"`, `createdAt`; deletes to unfollow. |
| Business review | `reviews/{businessId}_{uid}` | Deterministic per-member document; writes `businessId`, `businessName`, `userId`, `reviewerId`, `reviewerName`, `rating`, `comment`, `status: "pending"`, `createdAt`. |
| Business-owner activity | `posts/{autoId}` | Writes owner UID, `authorType: "business"`, business ID/name/photo, text, location fields, images, empty likes array, timestamp. UI checks owner and approved status first; rules must enforce both. |
| Community feed post | `communityPosts/{autoId}` | Writes `userId`, author name/photo, text, image URL, `status: "published"`, `createdAt`, `updatedAt`. |
| Business listing | `businesses/{autoId}` or existing listing | Create payload begins with `ownerId`, `ownerEmail`, business name/category/location/contact/description/offerings, `status: "pending"`, timestamps; edit path uses updateDoc. Full edit payload still needs separate line-level extraction. |
| Settings appearance | `users/{uid}` | Merge-writes `preferences.theme` and `updatedAt`, then reads back for verification. |
| Settings display name | `users/{uid}`, then `publicProfiles/{uid}` | Two sequential merge writes after updating Firebase Auth profile. Partial success is possible if the second write is denied. |
| Settings privacy | `users/{uid}` | Updates `preferences.profileVisible` and `updatedAt`; online-status preference is delegated to a helper and needs its own source inspection. |
| Settings sounds | `users/{uid}` | Updates `preferences.sounds` and `updatedAt`. |
| Account deletion request | `supportReports/{autoId}` | Creates a support request with category, subject, explanatory message, contact email, reporter UID, relatedBusiness, timestamp, and `status: "New"`. |

## Important rule-design implications

1. **Protect shared post arrays.** `likes` and `savedBy` are changed on the post document itself. Rules should permit only the authenticated user's own membership change, preserve all other members' entries, and prevent arbitrary changes to post content or ownership through the same update.
2. **Separate authoring from moderation.** Community post creation currently sets `status: "published"` from the client. If publication requires moderation, this client payload conflicts with that workflow. Rules should not let ordinary members set privileged moderation states. Decide whether published-on-submit is the intended product policy before writing rules.
3. **Business approval must be server-enforced.** The business activity UI checks that the signed-in user owns the listing and that its status is approved. Client checks are bypassable; rules must independently verify ownership and approval using trusted Firestore data.
4. **Review status is client-supplied.** New reviews include `status: "pending"`; rules should require the initial value and block members from changing moderation status later.
5. **Business listing status is client-supplied.** New listings include `status: "pending"`; updates must not allow an owner to change status to approved/verified or transfer ownership.
6. **Settings writes are split.** Display-name save writes private and public documents sequentially, not atomically. A permission failure can leave the two profile projections out of sync. Treat this as a client reliability issue as well as a rules test case.
7. **Reports need immutable reporter identity.** Both feed and photo reports are created by the current user; rules should bind reporter UID to auth.uid and enforce reasonable field/type/length constraints. Admin status updates must be a separate privileged path.
8. **Conversation messages use a split write.** The message document is written and server-read first; inbox preview/unread count update is attempted separately and can fail without undoing the message. Rules should test both writes independently.

## Required emulator cases to add

- Member can like/unlike own feed reaction; cannot add/remove another UID or alter post author/content through the likes update.
- Member can save/unsave a post only by changing their own `savedBy` membership; cannot rewrite other saved members.
- Member can create a comment with their own UID; cannot impersonate another author or write oversized/invalid fields.
- Member can create/delete only their own repost document.
- Member can follow/unfollow using their own follower UID; cannot forge another follower.
- Member can report another member's post/photo with reporter UID fixed to auth.uid; cannot report as someone else or set privileged review fields.
- Business owner can update permitted business media/profile fields, but cannot change `ownerId`, approval status, or verification fields.
- Only an approved business owner can create business-authored activity; a non-owner or pending/rejected business owner is denied.
- Member can submit a pending review for a business; cannot create an approved review or edit moderation fields.
- Business listing create is pending-only; owner edits permitted business fields without changing ownership or approval state.
- Community post create/update/delete follows the intended moderation policy; specifically resolve whether client-created `published` status is allowed.
- Member can update only their own settings fields and cannot write admin-only preferences or another user's document.
- Settings display-name partial failure is detectable and recoverable; test the two sequential writes as separate operations.
- Account deletion support request must bind `reporterUid` to auth.uid and prevent status escalation.

## Coverage limits and next source checks

This pass confirms the payloads above from the reviewed source branch. It does not establish that every indirect helper or imported module has been inventoried. The favorites helper's creation path, full business-listing edit payload, online-status helper, and remaining messaging/call/admin write paths need additional extraction. Exact deployed production Firestore rules are still not present in the repository; the existing emulator fixture is not a substitute for that baseline.

**Verdict:** More concrete write contracts are now documented, but no production compatibility pass/fail verdict is possible until the exact deployed rules are available and exercised in an isolated emulator.
