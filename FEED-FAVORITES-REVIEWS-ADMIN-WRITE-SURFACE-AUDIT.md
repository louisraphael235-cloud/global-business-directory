# Feed, Favorites, Reviews and Administration Write-Surface Audit

**Status:** review-only static source inventory.
**Inspected source branch:** `rebuild/gbd-clean-start`
**Review branch:** `review/education-autocomplete-only`
**Production impact:** none. No application code or production rules changed.

## Additional client write paths found

This audit extends the account/profile and secondary collection audits. It identifies more Firestore paths used by the live website source and the security scenarios that must be tested.

| Feature / source | Collection path(s) observed | Operations / data | Required rule checks |
|---|---|---|---|
| Main feed follow — `home.html`, `public-member.html` | `follows/{followerId}_user_{targetId}` | Create/delete follow record with `followerId`, `targetId`, `targetType: "user"`, timestamp | Authenticated follower must equal UID; cannot follow self; target must exist; only follower can delete |
| Main feed comments — `home.html` | `posts/{postId}/comments/{commentId}` | Create comment with author ID/name/photo, text, timestamp | Author ID equals UID; parent post exists; text length and allowed fields; no forged author |
| Reposts — `home.html` | `posts/{postId}/reposts/{uid}` | Create/delete repost record with author identity and timestamp | Document ID equals authenticated UID; only own repost can be removed; parent post exists |
| Post reactions / likes — `home.html` | Main post document (exact update expression should be checked in full handler) | Like state and count/list update | Prevent one member editing another member's post or forging another user's like; enforce safe atomic array transforms |
| Post reports — `home.html` | Reports collection (confirm exact path in handler) | Create report with reporter, target and reason | Reporter equals auth UID; bounded reason; report cannot be edited by reporter after submission |
| Saved photos/posts — `home.html` | Favorites collection (confirm exact path in helper) | Save/remove favorite records | Owner-only access; constrain type and target reference; avoid arbitrary cross-user writes |
| Main feed publishing — `home.html` | `posts` | Create post with author, text, images/videos and location metadata | Author equals UID; size/count/type limits; status and moderation fields cannot be forged |
| Business reviews — `business.html` | `reviews` | Create review and comment; admin later updates review status | Reviewer equals UID; business exists and is eligible; prevent duplicate abuse if required; only admin can change moderation status |
| Site reviews — `index.html` | `reviews/{reviewId}` | Set review record from landing-page flow | Authenticated/guest policy must be explicit; validate rating/text; prevent arbitrary status or owner fields |
| Admin member controls — `admin/members.html` | `accountControls/{uid}` | Admin disables or updates account-control record | Strict admin authorization; immutable/validated control fields; member cannot write another account's controls |
| Admin categories — `admin/settings.html` | `directoryCategories/{categoryId}` | Create, edit, delete category | Admin-only create/update/delete; validate names and descriptions |
| Admin announcements — `admin/settings.html` | `siteAnnouncements/{announcementId}` | Create, publish/unpublish, delete announcements | Admin-only; validate status transitions and creator identity |
| Admin audit trail — admin pages | `adminActivity/{activityId}` | Append action, details, admin email/UID and timestamp | Admin-only create; prevent edit/delete; do not trust client-supplied admin identity without checking auth |

## Important findings

1. **Feed writes span multiple paths.** Posts, nested comments, reposts, follows, likes, reports, and saved items must be checked separately. A rule for `posts` does not automatically secure nested subcollections unless matching rules explicitly cover them.
2. **User-controlled author fields are not proof of identity.** For every create operation, rules must bind the author/reporter/follower ID to `request.auth.uid`.
3. **Admin-managed content needs server-side authorization.** Directory categories, announcements, account controls, review moderation and admin activity must not be writable by ordinary members.
4. **Review creation and moderation are different privileges.** A member may be allowed to create a review, but must not be able to change its moderation status.
5. **Favorite helper paths need exact confirmation.** The feed source calls shared helper functions for saved items; their concrete collection path and payload should be included in the final source extraction before rules are approved.
6. **Some source handlers use dynamic payloads or compact one-line code.** This document records verified collection names where visible and marks paths needing a full handler read rather than guessing.

## Added emulator test cases

- [ ] A member follows another member; the stored follower ID matches auth UID.
- [ ] A member cannot create a follow record for another follower UID.
- [ ] A member cannot follow their own profile.
- [ ] A member cannot delete another member's follow record.
- [ ] A member creates a comment only as themselves under an existing post.
- [ ] A member cannot comment under a nonexistent post.
- [ ] A member creates/deletes only their own repost.
- [ ] A member cannot modify another author's post or impersonate another liker.
- [ ] A member submits a report with reporter ID bound to auth UID.
- [ ] A member cannot read or rewrite another user's saved favorites.
- [ ] A member publishes a post only as themselves and cannot set privileged moderation fields.
- [ ] A member creates a review with valid fields but cannot set or change admin moderation status.
- [ ] An unauthenticated review submission is accepted or rejected according to the explicitly chosen product policy.
- [ ] Only an administrator can create, update, or delete directory categories.
- [ ] Only an administrator can create, publish, unpublish, or delete site announcements.
- [ ] Only an administrator can create account controls for a member.
- [ ] Admin activity records can be created only by an administrator and cannot be edited/deleted by clients.

## Remaining work before a complete rules verdict

- Inspect full helper bodies for favorites, reports, likes and review creation to capture exact document paths and payloads.
- Extract all Firestore write operations across every production HTML/JS source file, including dynamic references and batch/transaction writes.
- Obtain the exact deployed rules text and use it unchanged as the emulator baseline.
- Run the complete test matrix against that baseline; do not treat static source findings or fixture-only CI results as proof of production compatibility.

## Conclusion

The website uses more Firestore write surfaces than the account/profile area alone. The feed and admin content-management paths add nested collections and privileged operations that must be included in the final emulator suite. This audit is a checklist of client behavior, not a production security pass/fail report.
