# GBD Firestore Rules — Review Findings

**Baseline:** `firestore.rules.review`  
**Branch:** `review/approved-home-feed-message-design-dec28`  
**Target project:** `gbd-rebuild`  
**Status:** static review only; emulator tests not yet run; nothing deployed.

## Critical — profile privacy boundary

1. `/publicProfiles/{userId}` permits all active users to read the entire document. Its allowed fields include age, gender, school history, profession, qualification, country, city, company, position, hometown, website, relationship status, religion, hobbies, interests, languages, life events, and custom details. Firestore rules cannot hide selected fields within a readable document. A private/friends visibility setting stored in `users/{userId}.profileVisibility` does not protect a copy placed in `publicProfiles`.
2. `/friendsProfiles/{userId}` permits a mutual friend to read the entire document. The writer must copy only fields explicitly set to friends visibility. The rules currently do not enforce that relationship between the private source and the public/friends projections.
3. Required design: keep private source data in `users/{uid}`; publish only public fields in `publicProfiles/{uid}`; put only friends-visible fields in `friendsProfiles/{uid}`. The client must build projections from visibility settings, and rules must validate the allowed projection contract. Do not add field-level privacy assumptions to Firestore rules.

## High — client-authored missed-call events

4. `validMissedCallEvent` accepts a client-created `missed` event when a call document is ended and has no `acceptedAt`. This does not prove the callee actually missed the call: caller cancellation, setup failure, or race conditions can satisfy the same test. The client should not be trusted to decide the authoritative missed outcome.
5. Interim safe policy: deny client-created `missed` events until a trusted backend records an authoritative outcome. Preserve declined/completed only after testing their exact client contract. A backend timeout/acceptance race handler is a separate required task.

## High — optional videos field

6. `validPostVideos()` safely obtains the optional field with `get('videos', [])`, but the post-create expression later reads `request.resource.data.videos.size()` directly. A text-only or image-only post that omits `videos` may fail evaluation. Use the same safe default for the non-empty-content check, e.g. `request.resource.data.get('videos', []).size()`, then test omitted, empty, and populated values.

## Medium — hidden-for toggle

7. `validHiddenForChange()` only permits the caller's own `hiddenFor[uid]` value to become true. It does not permit changing it back to false, so unhide may be impossible through this rule. The fix must constrain the changed key to the authenticated UID and validate a boolean value, while preventing changes to another participant's key. Confirm the client stores false or removes the key before choosing the exact rule.

## Medium — incomplete document validation

8. Business creation currently checks only `ownerId` and `status`; it does not enforce a field allowlist, required field types, lengths, or timestamps. Tightening this safely requires matching the actual business creation payload and update flows. Do not invent an allowlist without inspecting the client writer.
9. Favorites creation checks ownership but does not enforce a strict field allowlist or document ID convention. Inspect the actual favorite writer before tightening.
10. Review creation similarly checks reviewer ID and pending status but has no complete field allowlist or timestamp contract. Inspect the client writer before tightening.

## Other observations

11. `validOwnListChange` allows one UID to be added or removed from each supported conversation list. This is intentionally broad for typing/archive/mute/pin but should be regression-tested with malformed existing data and attempts to modify another participant's membership.
12. `validUnreadCountsChange` contains a self 0→1 branch and a self reset-to-zero branch. Preserve these only after tests confirm intended sender/recipient update flows; test that users cannot set arbitrary counts or modify the other participant's count except the permitted +1.
13. Cloudinary URL prefix checks do not prove that an uploaded asset is an image/video/audio of an allowed size, duration, or content. Firestore rules cannot inspect the remote asset. Those controls require trusted upload enforcement and/or backend validation.
14. Stories are not present in this ruleset. Keep story writes denied until the complete story schema, audience logic, expiry enforcement, media upload constraints, and viewer-write contract are implemented.
15. No notification collection rules are present here. Do not add broad notification permissions without inspecting the actual notification writers and schema.

## Proposed correction sequence

1. Resolve profile projection/privacy architecture and client sync contract.
2. Fix the optional videos access using a default-safe read.
3. Confirm and fix hidden-for unhide behavior against the client payload.
4. Move authoritative missed-call classification to a trusted backend; block client-authored missed events in the interim.
5. Inspect business, favorite, and review client writers, then write exact field/type validators.
6. Run Firestore Emulator compilation and the full test matrix in `FIRESTORE-EMULATOR-TEST-PLAN.md`.
7. Review the complete diff and obtain explicit release approval before any production deployment.

## Safety status

- The exact rules supplied by the owner are preserved as the review baseline.
- No production rules, Firebase project configuration, app code, Worker, Hosting, or Realtime Database files were changed by this review.
- No emulator tests have been run yet.
- Do not deploy this review rules file.


## Client-writer cross-check — confirmed integration mismatches

16. **Business owner update can be rejected.** The member business form explicitly sets `status: 'pending'` when an approved listing's important details change. The owner update rule requires `request.resource.data.status == resource.data.status` and does not allow `status` in the owner's affected-key allowlist. Therefore the intended “send changed business details back for review” flow conflicts with the current rules. The safe correction must allow only the owner to transition their own approved listing to pending under the exact reviewed-field condition, while keeping approval/rejection admin-only.
17. **Business create payload is broader than the rule contract.** The current client creates a business with `ownerEmail`, `createdAt`, `updatedAt`, business fields, and media URLs. The current create rule does not use `keys().hasOnly`, does not validate the timestamp, and does not validate the field types/lengths. Since approved business documents are readable by active users, owner email should not be stored in the publicly readable business document unless it is intentionally public. Move contact/private owner data to an owner-only document or omit it from the public business record. Exact field allowlist must match the complete client writer.
18. **Current post composer is image-only.** The reviewed `home.html` composer supports up to 20 images and uploads them to Cloudinary, but no video picker/upload flow was found in the inspected composer. The Firestore rule allowing up to five video URLs does not implement video posting. Do not describe video posting as working until the UI, upload policy, and rules are implemented and tested together.
19. **Current member public-profile sync is minimal.** The inspected `member.html` writer syncs only userId, username, displayName, profilePhoto, coverPhoto, bio, and updatedAt into `publicProfiles`. The rules permit many additional personal fields in that collection. The current writer does not appear to publish those fields in this path, but any other writer or future code could expose them. Keep the projection allowlist minimal and inspect every writer before deciding the final privacy migration.
20. **Delete-for-me only sets hiddenFor to true.** The inspected `messages.html` client writes `hiddenFor.<uid> = true`; no unhide action was found in the inspected message action flow. The rules' true-only behavior currently matches the observed delete-for-me writer. Do not broaden it to false until an actual unhide UI/contract is defined.



## Review rules changes applied — not deployed

The review-only file `firestore.rules.review` now contains four targeted changes:

- **Business resubmission:** an owner may return their own approved business to `pending` only when one or more of the reviewed business identity/detail fields change. The status transition is still not available to an owner from rejected/pending states, and admin approval/rejection remains in the admin-only branch.
- **Optional post videos:** the post content check now reads `videos` with a default empty list, consistent with `validPostVideos()`. This removes the direct missing-field access for text-only/image-only posts.
- **Client missed-call events:** client-created call event messages now accept only `declined` and `completed`. Client-authored `missed` events are denied pending trusted backend outcome classification.
- **Hidden-for:** left unchanged. The inspected UI only sets the caller's own flag to true; no unhide flow was found, so changing the rule would be speculative.

## Remaining blockers before emulator testing/release

- **Public profile privacy:** sensitive personal fields remain in the `publicProfiles` allowlist. A safe migration must first remove private/friends-only values from existing public documents and confirm all profile writers/readers. Do not deploy a restrictive projection rule before migration or profile writes may fail.
- **Business owner email:** current business creation writes `ownerEmail` into a publicly readable business document. The client writer must stop writing that field and any existing public business documents must be migrated before the field is prohibited in rules.
- **Business create validation:** no strict allowlist/type validation added yet. It must be built against the actual client payload after the ownerEmail migration is planned.
- **Emulator:** no Rules Emulator compile or behavior tests have been run. The modified file is an unverified review draft.


## Privacy migration plan

The staged migration, including profile projection backfill, business owner-email removal, client-writer updates, emulator acceptance tests, and release gates, is documented in `FIRESTORE-PRIVACY-MIGRATION-PLAN.md`. This is a plan only; no migration or client changes have been performed.


## Additional privacy-path inventory — Dec 29 review

21. **A second business-create writer also stores ownerEmail.** The standalone `businesses.html` submission flow writes `ownerEmail: user.email || ""` into the public `businesses` document. Removing the field from `member.html` alone would leave the exposure in place. Its create payload includes ownerId, ownerEmail, businessName, category, country, city, address, description, offerings, phone, website, status, createdAt, updatedAt, photos, profilePhoto, and coverPhoto. Its edit writer updates the business identity/details and media fields without rewriting ownerEmail.
22. **Business listing public reader does not need ownerEmail.** The inspected `business.html` public detail page reads the approved business document and renders business identity, description, offerings, phone, address/location, website/media and business activity. No `ownerEmail` use was found in the inspected page. This supports removing login email from public business documents after all writer paths and admin/notification flows are checked.
23. **Member business create path is not the only writer.** `member.html` also creates business documents with ownerId, ownerEmail, status, timestamps, business fields and media URLs. Its owner listing reader queries by ownerId; the home feed and business detail pages read approved records. Business verification buttons in both member and standalone business-management screens update verificationStatus, verificationRequestedAt and updatedAt; these fields must be accounted for in the final contract.
24. **Public profile read dependencies are wider than the profile page.** The inspected `public-member.html` reads `publicProfiles/{uid}` for displayName, username, city, country, bio, profilePhoto, coverPhoto and verification indicators. `home.html` uses public profile records for verification badges and member identity/avatar data. `messages.html` uses publicProfiles for chat contact details, avatars and member conversation creation. Keep these minimal identity fields in the public projection, or migrate each reader before changing the projection shape.
25. **The current member profile save path only edits displayName and bio.** It writes the private `users/{uid}` record first, then merges the minimal public projection. The reviewed path does not currently write profileVisibility, friendsProfiles or the expanded education/religion/relationship fields. Their complete save/read implementation is not present in this member.html flow and must be found in other pages before final rules are designed.

These are static source observations from the review branch, not runtime or emulator verification. No client files or Firestore data were changed.


## Registration and settings profile-path findings — Dec 29 review

26. **Registration writes a minimal public profile.** The inspected `account.html` registration helper writes account data (including the login email) to `users/{uid}`, then reserves a username and creates/merges `publicProfiles/{uid}` with userId, username, displayName, profilePhoto, coverPhoto, bio, and updatedAt. This is another public-profile writer that must remain compatible with any projection allowlist.
27. **Settings also writes to the public profile.** The inspected `settings.html` display-name save writes displayName and updatedAt to both `users/{uid}` and `publicProfiles/{uid}`. The privacy control writes only `preferences.profileVisible` into the private user document and updates online-status preference. It does not implement the per-field Public/Friends/Only-me visibility controls discussed for the profile fields.
28. **Do not confuse profile discovery with field-level privacy.** The existing `profileVisible` checkbox is a single profile-discovery preference; it is not a substitute for field-level projections. The requested individual field visibility and friends-only projection require a separate client workflow and data migration. The user has asked to defer settings UI work; this audit only records the current behavior and does not change Settings.
29. **Registration contact data remains private.** The registration helper stores the authenticated user's email in `users/{uid}`; it does not copy that email into the minimal public profile payload. Keep this separation when tightening rules.

These observations are static source review only. No Settings or registration code was changed.


## Admin and complete business mutation inventory — Dec 29 review

30. **Admin review currently depends on public ownerEmail.** `admin/review.html` renders `businesses.ownerEmail` in both pending-listing review and verification-request review. A direct removal of ownerEmail would make those admin screens display “Not provided”. This is a migration dependency, not a reason to keep login email in publicly readable business documents. Replace this admin lookup with a trusted admin-only join to `users/{ownerId}.email` (or a backend-provided private contact view) before deleting legacy ownerEmail.
31. **Admin member management already joins private users by ownerId.** `admin/members.html` loads publicProfiles, users, accountControls and businesses; it displays the business owner's email from `users/{ownerId}.email`, not from the business document. This provides a working pattern for the admin review migration.
32. **Admin review is a privileged writer to business moderation fields.** Listing moderation updates `status` to approved/rejected and updatedAt. Verification moderation updates verified, verificationStatus (approved/rejected), verificationReviewedAt and updatedAt. Owner verification requests set verificationStatus=pending and verificationRequestedAt. These transitions must be represented separately in the final rules; owners must not self-approve or set verified=true.
33. **Business owner detail page has additional media writers.** `business.html` allows the authenticated owner to update profilePhoto, coverPhoto, photos and updatedAt, including photo deletion. It checks ownership in the client; Firestore rules must independently enforce the owner and media-field contract.
34. **Consolidated business field inventory from inspected writers:** ownerId; legacy ownerEmail; businessName; category; country; city; address; description; offerings; phone; website; status; createdAt; updatedAt; photos; profilePhoto; coverPhoto; verificationStatus; verificationRequestedAt; verified; verificationReviewedAt. Not every field is written by every path. Any additional legacy or admin-managed fields still need repository-wide verification before a strict exact-key allowlist is finalized.
35. **Environment mismatch is a release blocker.** The inspected `admin/review.html`, `admin/members.html`, and `business.html` Firebase configurations point to the older `global-business-director-7b2ee` project, whereas the rules review plan targets `gbd-rebuild`. Do not assume the current review branch pages are operating against the new project or that the reviewed rules can be safely applied to their live database. Project alignment must be deliberately resolved and tested before any rollout.
36. **Admin email privacy migration must not expose users documents to ordinary members.** The safe direction is to keep login email in `users/{uid}`, allow admin-only reads, and update the admin review page to fetch owner email by ownerId using the existing admin-authorized users read path. Do not create a publicly readable private-business contact document.

Static code review only. No client files, database documents, rules deployment, or project configuration were changed.


## Admin review collection and authorization findings — Dec 29 review

37. **Admin activity log writer:** `admin/review.html` appends documents to `adminActivity` with action, details, adminEmail, adminUid and createdAt. The page wraps this write in a catch-and-warn handler, so activity logging failure does not block the underlying moderation action. Rules should allow only the designated admin to create log records and should deny client edits/deletes unless a separately justified retention workflow exists.
38. **Support reports contain private member information:** the Admin review page reads the entire `supportReports` collection and renders message, contactEmail, reporterUid, relatedBusiness, status and replyHistory. This collection must be admin-readable only; a broad signed-in read would expose private support messages and contact details.
39. **Support report moderation writes:** the Admin review page updates status, adminNote and updatedAt; appends replyHistory entries containing toEmail, subject, message, sentBy and sentAt; and creates/merges `accountControls/{uid}` to disable website access for an account-closure request. These are privileged admin-only operations. The website account block does not delete the Firebase Authentication account; the page explicitly treats final account deletion as a separate step.
40. **Admin client checks are not a security boundary:** `admin/review.html` checks the signed-in UID against the designated ADMIN_UID before displaying the dashboard, but Firestore rules must independently enforce admin authorization for every admin collection read/write and moderation transition. Hiding the UI or checking the UID in browser JavaScript is not sufficient.
41. **Member connections page is read-only in the inspected path:** `member-connections.html` queries `follows` to display followers/following; no follow create/delete writer was found in that page. The follow/unfollow writer must be identified elsewhere before finalizing the follows rule contract.
42. **Additional project mismatch confirmed:** `admin/review.html` explicitly initializes Firebase with projectId `global-business-director-7b2ee`. This confirms the Admin review page is not configured for the `gbd-rebuild` rules-review target. Do not run the review rules against the page's configured project or change the project target without an explicit environment decision.

These findings are static code observations only. No client files, Firestore data, Firebase configuration, rules deployment, or production environment were changed.


## Report, notification and follow-path cross-check — Dec 29 review

43. **Account-deletion request writer:** `settings.html` creates `supportReports` documents with category, subject, message, contactEmail, reporterUid, relatedBusiness, createdAt and status. This is a member-authored report that contains contact information and account identity; the create rule should bind reporterUid to auth.uid, validate the fixed request type/allowed fields and lengths, and prevent members from reading or changing support reports after submission.
44. **Support admin workflow fields:** `admin/review.html` updates support report status, adminNote and updatedAt; it appends replyHistory objects containing toEmail, subject, message, sentBy and sentAt; and it writes accountControls for the account-closure workflow. These mutations must be admin-only and narrowly field-validated. The reply email is sent by the admin page's EmailJS integration; the Firestore history write follows that send.
45. **Two separate community-post report entry points:** `home.html` and `community.html` both create `communityReports` documents. The home-feed schema is postId, postOwnerId, reporterId, reporterName, reason, status=pending and createdAt; the community-page schema is the same core identifiers with a 300-character reason cap and reporterName sourced differently. Admin moderation in `admin/community.html` reads the collection and updates status, reviewedAt and reviewedBy. Rules must validate reporterId==auth.uid, constrain status on create to pending, and reserve moderation fields/status transitions to the designated admin. Do not expose the full report collection to ordinary members.
46. **Messaging-contact reports use a distinct collection:** `messages.html` creates `reports` documents with type=messaging_contact, reportedUserId, reporterId, conversationId, reason (up to 1000 characters), status=new and createdAt. This is separate from `communityReports` and `supportReports`; its read/moderation workflow and exact Admin reader/writer still need to be located. Do not assume one report schema or broad read rule covers all three collections.
47. **Notification read state is currently client-local:** `notifications.html` derives notification items from follows, conversations, calls, posts, comments and business-follow records. Mark-read state is stored with local `localStorage` via `saveReadState()`; this inspected page does not write notification documents to a Firestore `notifications` collection. Avoid adding a broad notifications write rule based only on this UI.
48. **Follow writer remains unlocated:** `public-member.html`, `member-connections.html`, `messages.html` and `notifications.html` read/query `follows`, but the inspected paths do not create or delete follow documents. The follow/unfollow writer may be in another page or script; do not finalize a strict follows write contract until it is found.
49. **Post interaction rules need to account for nested writers:** the home feed creates `posts/{postId}/comments` documents with authorId, authorName, authorPhoto, text and createdAt; it creates/deletes `posts/{postId}/reposts/{uid}` documents keyed by the current user's UID; and it updates the post likes array with arrayUnion/arrayRemove of the current UID. Each operation needs ownership and field validation, including protection against modifying another user's like/repost state.

These are static source observations on the review branch. No website code, Firestore data, Firebase configuration, rules deployment, or production environment was changed.


## Follow writer and report-workflow trace — Dec 29 review

50. **Follow/unfollow writer located:** `public-member.html` uses deterministic document IDs `{currentUid}_user_{targetUid}` in `follows`. Follow creation writes exactly followerId, targetId, targetType=`user` and createdAt=serverTimestamp(); unfollow deletes the same document. The UI prevents self-follow and only exposes the action on another member's public profile. Rules should enforce auth.uid==followerId, targetId!=followerId, targetType==user, deterministic document ID, valid target user existence as appropriate, and server-controlled createdAt. Delete should require the same authenticated followerId and matching document ID.
51. **No follow writer found in member directory or connection list:** `members.html` and `member-connections.html` display public profiles and follow relationships; the actual mutation is in `public-member.html`. This closes the previously open member-follow writer trace for the inspected user-follow feature. Business-follow may be a separate writer and still needs its own trace.
52. **Messaging-contact report Admin workflow remains unresolved:** `messages.html` creates `reports` documents of type `messaging_contact`. The inspected `admin/review.html` reads `supportReports`, and `admin/community.html` reads `communityReports`; neither reads the `reports` collection in the inspected code. Do not assume these messaging reports are reviewed by either existing Admin screen. The report queue/retention/reader workflow is a product gap to resolve before granting broad reads.
53. **Community report admin mutation confirmed:** `admin/community.html` updates status, reviewedAt and reviewedBy on `communityReports`, and deletes `communityPosts`. These writes must be admin-only; report status values used by the UI are pending, reviewing, resolved and dismissed.
54. **Business-follow path still separate:** notification code queries business-follow records, but this pass did not locate the corresponding create/delete writer. Do not infer the business-follow document schema from read-side notification code alone.

No source files or Firebase configuration were modified; only this audit document was updated on the review branch.


55. **Business-follow writer located:** `business.html` creates and deletes records in the same `follows` collection using deterministic IDs `{currentUid}_business_{businessId}`. Creation fields are followerId, targetId, targetType=`business` and createdAt=serverTimestamp(). The UI prevents a business owner from following their own business. Rules should require auth.uid==followerId, targetType==business, deterministic ID, an existing target business, and auth.uid != targetBusiness.ownerId; deletion should be limited to the same follower. This is a separate target validation from user follows.
56. **Follows collection supports two target types:** user follows use `{uid}_user_{targetUid}`; business follows use `{uid}_business_{businessId}`. A single rule can validate the two exact formats with explicit branches, but must not allow arbitrary targetType values or caller-selected IDs that do not match the relationship fields.
57. **Business follow notification read path confirmed:** `notifications.html` listens for `follows` where targetId is each business ID and targetType is business, then derives new-follower entries locally. This does not create notification documents.


58. **Messaging-contact report Admin queue not present in inspected Admin pages:** `messages.html` creates `reports` records with type=`messaging_contact`, reportedUserId, reporterId, conversationId, reason (trimmed to 1,000 characters), status=`new`, and createdAt. Inspected Admin pages `admin/review.html`, `admin/community.html`, `admin/index.html`, `admin/activity.html`, `admin/settings.html`, and `admin/members.html` contain no reader or moderation flow for this `reports` collection. The dashboard count includes `supportReports`, not `reports`. This is an unresolved moderation gap.
59. **Recommended safe interim handling for `reports`:** allow an authenticated reporter to create only a valid messaging_contact report with reporterId==request.auth.uid, reportedUserId!=request.auth.uid, required non-empty conversationId/reason, reason length <=1,000, status exactly new, and createdAt=request.time; deny client reads, updates and deletes. Before any Admin read permission is added, build and verify an Admin-only review queue and define permitted status transitions and audit logging. Consider validating that the reporter is a participant in the referenced conversation and that reportedUserId is the other participant; the current client payload alone is not proof of conversation membership.
60. **Admin dashboard omission:** `admin/index.html` currently counts supportReports and other review queues but not messaging-contact `reports`. Add a count and queue only as part of a separately reviewed Admin moderation implementation; no UI change was made in this audit.


## Calls, conversations and business-post writer cross-check — Dec 29 review

61. **Call documents are client-created and participant-scoped:** `messages.html` creates a `calls/{callId}` record with conversationId, callerId, calleeId, callerName, calleeName, participants (two UIDs), callType (voice/video), status=ringing and createdAt. Before creation, the client reads the conversation and checks both users appear in its participants array. Firestore rules must independently require the caller to equal auth.uid, require exactly the caller and callee as participants, verify both are members of the referenced conversation, reject self-calls, validate callType/status and timestamp, and prevent arbitrary caller/callee identity fields.
62. **Call status has several client transitions:** the caller/callee updates call documents to accepted, rejected or ended and updates updatedAt; acceptance also writes acceptedAt. A timed-out call creation may be ended after a late response. Rules should permit only the appropriate participant to perform valid transitions, prevent status rollback or participant changes, and validate acceptedAt/updatedAt. The client currently uses status values ringing, accepted, rejected and ended in the inspected flow; missed-call authority must remain backend-controlled.
63. **Call signaling uses both fixed and generated document IDs:** offer and answer use `calls/{callId}/signaling/offer` and `/answer`; video-upgrade signaling is appended with addDoc and uses kinds upgrade-offer/upgrade-answer. Signaling payload contains senderId, recipientId, kind, payload (WebRTC session description) and createdAt. Rules must require call participation, senderId==auth.uid, recipientId is the other participant, constrain kind to the supported signaling contract, and validate required payload/timestamp. Do not allow unrelated users to read or inject signaling.
64. **Messages are stored under conversation subcollections:** outgoing messages are written to `conversations/{conversationId}/messages/{messageId}` with senderId, senderName, message content/media fields and createdAt. The parent conversation's lastMessage, lastMessageAt and recipient unreadCounts are updated separately. Rules must require conversation membership for reads and writes, bind senderId to auth.uid, validate message/media fields and lengths, and restrict preview/unread updates to the permitted participant-specific changes.
65. **Message-management mutations need narrow rules:** the client supports delete-for-me by setting only `hiddenFor.{auth.uid}=true`; delete-for-everyone uses a batch to blank text/mediaUrl and set deletedForEveryone, deletedBy and deletedAt; sender edits, pinning, reactions and other message actions are additional mutation paths to verify against their exact field payloads. Do not grant participants unrestricted updates to arbitrary message fields.
66. **Conversation creation has two distinct transaction schemas:** business conversations use deterministic ID `{businessId}_{customerUid}` and fields businessId, businessName, customerId, customerName, ownerId, ownerName, participants, lastMessage, createdAt and lastMessageAt. Member conversations use `member_{sortedUid1}_{sortedUid2}` and fields conversationType=member, businessId empty, businessName (member display name), customerId/customerName, ownerId/ownerName, participants (sorted pair), lastMessage and timestamps. Both are created only if the deterministic document does not already exist. Rules should validate the correct ID/schema branch, participant identities, business owner relationship for business conversations, and no self-conversation.
67. **Business posts share the main `posts` collection:** `business.html` creates posts with authorId=currentUser.uid, authorType=business, businessId, authorName, authorPhoto, text, city, country, area, location, images, likes=[] and createdAt. The user post composer has a different schema and uses authorId plus location/media fields. Rules must explicitly validate personal vs business post branches, require the business owner to own an approved business, enforce media limits/URL policy and prevent a client from claiming another business identity.
68. **Community posts are a separate collection and public feed:** `community.html` reads only communityPosts with status=published; signed-in members create documents with userId, authorName, authorPhoto, text (up to 2,000 chars), imageUrl, status=published, createdAt and updatedAt. Owners can delete their own post; other members can create communityReports. Rules should allow only validated create fields, bind userId to auth.uid, constrain status to published on create, restrict delete to owner/admin, and keep moderation actions admin-only. Public/anonymous read behavior must match the actual page, which loads the feed before login.
69. **Additional read-only scripts confirmed:** `nav-badges.js` listens to follows, conversations, posts/comments and businesses for badge counts; `member-connections.html` and `members.html` use read queries for follows/publicProfiles. No Firestore write operation was found in `nav-badges.js`, `presence.js`, or those two directory/connection pages in this pass.

These are static client-source observations only. Exact rules still need comparison against every message action writer, and no emulator tests, client changes, Firestore data changes, project changes, or deployments were performed.


## Message action and receipt audit — Dec 29 review

70. **Sender-only message edit and delete:** `messages.html` lets the original sender edit text-only messages by updating text, edited=true and editedAt; it updates the parent conversation preview separately. Sender deletion-for-everyone clears text/mediaUrl, nulls mediaType, and sets deletedForEveryone, deletedBy=auth.uid and deletedAt. Bulk delete uses the same field set. Rules must require sender ownership, reject edits to already-deleted messages, validate text length and timestamp, and ensure deletion cannot change sender/recipient identity or unrelated fields.
71. **Delete-for-me is a per-user map mutation:** the client sets only `hiddenFor.{auth.uid}=true`. Keep the rule restricted to the caller's own key; no unhide operation was found in the inspected UI.
72. **Delivery and read receipts are participant writes:** the recipient adds their own UID to deliveredTo and readBy arrays; when visible, the recipient also resets their own unreadCounts entry to zero. Rules should permit only the authenticated recipient to add their own receipt, never remove or add another user's UID, and restrict unread reset to the caller's own counter.
73. **Typing status is a participant-scoped array mutation:** `typingUsers` is updated using arrayUnion/arrayRemove for the authenticated UID. Permit only a participant to add/remove their own UID; do not allow arbitrary participant-list or conversation metadata changes through this field.
74. **Block list is stored on the private user document:** the current user updates `users/{uid}.blockedUsers` by adding/removing the peer UID. Rules must keep this owner-only, validate the array and prevent changing another user's block list. The UI's client-side check is not sufficient authorization.
75. **Important mismatch — missed-call DM event still written by client:** despite the review rules correction denying client-authored `missed` call events, `messages.html` still calls `recordMissedCallInDM(..., "missed")` and batch-creates a message with callStatus=missed, callEvent=true, callAudienceUid and related call metadata. The rules change therefore intentionally blocks this current UI path unless the event writer is migrated to a trusted backend or the client flow is redesigned. Do not weaken the rule merely to make this client write pass; resolve the product behavior and test it explicitly.
76. **Conversation settings and inbox flags need a writer trace:** the UI reads `pinnedBy` and `archivedBy` on conversation documents, but no corresponding write operation was found in the searched `messages.html` write calls. It also queries messages by `savedBy`, while no savedBy write was found. Treat pin/archive/save as unverified or incomplete rather than granting client write permissions based only on read-side UI. `chatWallpaper` does have a writer, which updates chatWallpaper and wallpaperUpdatedAt; validate it as a participant-scoped preference and constrain allowed values.
77. **Forward/reaction actions are not verified as working Firestore features:** the context menu advertises Forward and Save, but the inspected message action implementation did not reveal a matching forward/save writer; no reaction writer or reaction schema was found in the searched client code. Do not add permissive rules for these features until their actual payloads and intended behavior are implemented and reviewed.
78. **Call-event message writer requires its own schema branch:** `recordMissedCallInDM` creates deterministic message IDs `call-{callId}-{role}` and includes callEvent, callAudienceUid, callDirection, callPeerName, callType, callStatus, callId, senderId, senderName, text and createdAt, while updating the conversation preview. If retained, this should be a separately validated call-event path tied to a real call document and only the appropriate participant/audience; authoritative missed classification should be written by trusted backend logic.

These are static client-source observations only. The client missed-call write/rules mismatch is a confirmed integration issue. No code, Firestore data, Firebase project configuration, rules deployment, or production environment was changed.


## Additional Admin settings collection writers — Dec 29 review

79. **Admin activity has additional client writer:** `admin/activity.html` and `admin/settings.html` both append `adminActivity` records with action, details, adminEmail, adminUid and createdAt. The activity page also reads the collection. Rules must independently require Admin; bind adminUid to auth.uid; validate field types/lengths and server timestamp; deny client update/delete. Client-side logging is not tamper-proof and should eventually move to trusted backend if it is relied on as an audit record.
80. **New collection: `directoryCategories`:** `admin/settings.html` reads all categories, creates records with name (max 60 chars in UI), description (max 180 chars), createdAt and updatedAt; edits name/description/updatedAt; deletes by document ID. All reads and mutations should be Admin-only, with exact schema/length validation and server timestamps. No member-side category writer was found in this pass.
81. **New collection: `siteAnnouncements`:** `admin/settings.html` reads all announcements; creates title (max 100), message (max 1,500), status=draft or published, createdAt, updatedAt and createdBy=email; toggles status between draft/published; deletes announcements. Writes and private/draft reads should be Admin-only. Public announcement reads, if any, must expose only published documents and be confirmed against the public page reader before allowing them. Do not let ordinary clients publish or alter announcements.
82. **Admin settings page uses client-side UID gating and old Firebase project:** its inline code checks a hardcoded ADMIN_UID, but this is only a UI gate; Firestore rules must enforce Admin independently. Its Firebase config points to `global-business-director-7b2ee`, reinforcing the project mismatch blocker.

Static source observations only. No website files, Firestore data, Firebase config, rules or production deployment were changed.


## Business reviews, shared-call decline and public contact form — Dec 29 review

83. **New collection: `reviews/{reviewId}`:** the public directory reads only records with `status == approved`. A signed-in member submits a deterministic ID `{businessId}_{uid}` with businessId, businessName, userId, reviewerId, reviewerName, rating (1–5), comment (minimum 10 characters in UI), status=pending and createdAt. Admin review page reads pending reviews and changes status only to approved or rejected. Rules should allow authenticated create only when userId/reviewerId == auth.uid, exact fields, valid rating/comment, existing business, and the deterministic ID; owner cannot edit/delete or self-approve; only Admin may change pending to approved/rejected. Public queries must expose approved reviews only. Verify any edit/delete workflow before permitting it.
84. **Shared incoming-call decline writer:** `auth-guard.js` updates `calls/{callId}` to status=rejected and updatedAt=serverTimestamp when the incoming-call recipient declines from the global alert. Rules must allow only the callee/recipient (or other explicitly authorized participant role) to make this transition from a ringing state; caller and unrelated users cannot impersonate the callee. Keep call identity/participants immutable.
85. **Public contact form is a second supportReports writer:** `contact.html` can submit without authentication; it writes category, subject, message (UI limit 3,000), contactEmail, reporterUid (empty string for guests), relatedBusiness, createdAt and status="New". This differs from the authenticated settings-page support report schema/status. Rules need separate strict authenticated and guest-contact create branches. Guest submissions should require valid contactEmail, exact fields, length/type limits and a server timestamp; no guest read/update/delete. Consider trusted backend abuse controls/rate limiting; do not grant broad anonymous access to the supportReports collection. Admin review reads and moderates these reports.

Static source observations only. No client source, Firebase configuration, Firestore data, rules deployment or production environment was changed.


## Proposed rules vs collection checklist — gap review, Dec 29

86. **High — reviews create is under-validated:** current `reviews` create checks only active user, reviewerId==auth.uid and status=pending. It does not require/validate userId, businessId, reviewId deterministic pattern, reviewerName, rating range, comment type/length, business existence or server timestamp. An authenticated member could create malformed review documents or spoof rating/content fields. Tighten to the exact `index.html` payload and deterministic `{businessId}_{uid}` ID. Admin status update should also require the existing state is pending and only allow approved/rejected once.
87. **High — publicProfiles privacy visibility not enforced:** `publicProfiles` is readable by every active user and its write allowlist accepts age, gender, education, profession, relationshipStatus, religion, hobbies, interests, languages, lifeEvents and customDetails without checking the corresponding `users.profileVisibility` values. Firestore rules cannot field-mask reads. The current rule therefore does not implement per-field Public/Friends/Only-me privacy. Do not expose these fields in a globally readable projection until the app uses separate public/friends/private projections or a trusted projection writer that applies visibility. Keep private fields in `users`; residentialAddress must never be copied into publicProfiles.
88. **High — friendsProfiles is not visibility-bound:** owner can write any allowlisted friendsProfiles fields without proving each field is set to friends visibility in users.profileVisibility. Mutual friends can read the entire document. Until a trusted projection process enforces field-by-field visibility, this can disclose fields marked private/public incorrectly. Also its get/list rule must be checked against actual access patterns; list is denied.
89. **High — supportReports guest form is denied:** `contact.html` writes a guest report with reporterUid="" and status="New", but the current supportReports create rule requires isActiveUser() and reporterUid==auth.uid. The public contact form will fail for signed-out visitors. Add a narrowly validated guest-create branch or change the UI to require login; do not grant anonymous read/update access.
90. **High — business create is not exact-schema validated:** businesses create only binds ownerId and pending status. It does not constrain allowed keys, required fields, field types/lengths, timestamps, ownerEmail exposure or initial verification flags. Add exact create schema based on both create writers. Also ensure initial verified=false and verificationStatus cannot be set to approved by client.
91. **Medium — favorites collection missing from checklist and rules are too broad:** current favorites rules permit owner create/update/delete based mainly on userId, with no exact schema, target validation, deterministic ID or field constraints. No matching writer was confirmed in the inspected source inventory. Keep client writes denied until the writer and schema are found; add favorites to inventory.
92. **Medium — community savedBy has no confirmed writer:** rules allow any active member to add/remove own UID from communityPosts.savedBy, but source inventory has not confirmed a client writer. Do not enable this branch until its UI writer and exact data model are verified.
93. **Medium — post and community report links are not fully validated:** communityReports validates reporterId but does not verify the post exists or postOwnerId matches that post; it also omits reporterName length limit. Add parent existence/ownership validation and bound name. Similar exact report relationship checks should be considered for other report types.
94. **Medium — directoryCategories and siteAnnouncements rules only check Admin role:** any Admin client can write arbitrary fields/types and oversized content. Add exact key allowlists, title/name/message/description lengths, allowed status transitions and server timestamps; siteAnnouncements public reads correctly restrict non-admin reads to published docs, but verify anonymous/public requirement (current isActiveUser excludes signed-out visitors).
95. **Medium — adminActivity create is weakly validated:** current rule only checks isAdmin and adminUid==auth.uid. Require exact fields, types/lengths and createdAt==request.time; deny mutation/deletion as already done.
96. **Medium — supportReports replyHistory is only checked as a list:** Admin update can write arbitrary nested objects and potentially oversized content. Validate the exact reply object shape/field lengths or move reply creation to trusted backend. Admin status update should constrain transitions and timestamp fields.
97. **Medium — calls update allows weak ended transitions:** current rule permits caller or callee to set status=ended from ringing without an endedAt timestamp; endedAt validation is conditional only if changed. It also permits an accepted call to transition ended without requiring endedAt in the same update. Require endedAt==request.time whenever status becomes ended, and constrain optional duration/updatedAt fields to valid paired transitions.
98. **Medium — conversation unread count validation is inconsistent:** the current helper permits a participant to increase their own unread count from 0 to 1 and increments the other participant by one. Compare with actual client update semantics; restrict the signed-in participant to updating only their own read counter, and use trusted backend for increments to the other participant if possible.
99. **Medium — follows create does not prevent business owner following own business:** current rule checks target business exists and is approved, but does not check target business.ownerId != auth.uid. Add this condition to match UI rule.
100. **Medium — directoryCategories read access is broader than Admin-only checklist:** current rule allows all active users to read. Confirm whether signed-in member pages need this collection; if category metadata is public, consider anonymous read only if explicitly needed, otherwise retain authenticated read. Writes remain Admin-only but need schema validation.

This is a static comparison of the current review rules file against inspected writers. Findings are not yet applied to `firestore.rules.review`; no tests or deployments were performed.

101. **High — logged-out public discovery is blocked by active-user gate:** current `businesses`, `publicProfiles`, `posts`, `communityPosts`, `directoryCategories`, `reviews` and `siteAnnouncements` reads generally require `isActiveUser()`. That helper requires authentication (except the Admin UID). The product plan requires a public landing/directory before login, and `index.html` queries approved businesses and approved reviews without requiring sign-in. Those public queries will be denied for logged-out visitors. Decide the intended anonymous/public collections and allow only safe public projections/approved records to be read without authentication; keep pending/private records protected. Do not simply make every collection public.


## Hardened draft v2 — review-only changes (Dec 29)

A separate branch `review/firestore-rules-hardening-v2` now contains `firestore.rules.review-v2`. The original `firestore.rules.review` and production configuration were not changed.

### Changes made in v2
- Business creation now validates the observed writer's required fields, allowed keys, basic types/lengths, timestamps, pending status and non-verified initial state.
- Full `businesses` documents are readable only by their owner and Admin because the existing documents contain `ownerEmail`. This intentionally blocks member/public directory reads until a sanitized `publicBusinesses` projection is implemented and existing data is migrated.
- Public profile reads are limited to documents containing only the safe public projection fields and marked discoverable. Legacy docs containing personal profile fields remain private to their owner/Admin.
- Client writes to `friendsProfiles` are disabled and non-owner reads blocked until a trusted writer can enforce per-field Friends visibility.
- Review submission now checks the exact observed payload, deterministic `{businessId}_{uid}` ID, approved business, author binding, rating 1–5, comment length and server timestamp. Admin can approve/reject only pending reviews.
- Guest and authenticated support reports now share exact field/type validation, with distinct identity checks for guest versus signed-in submitters.
- Published site announcements and directory category metadata are readable publicly; draft announcements remain Admin-only.
- Call transitions to `ended` now require `endedAt == request.time` in the same update.
- The deny-all catch-all remains in place.

### Important unresolved blockers before any deployment
1. Implement and migrate a sanitized `publicBusinesses/{businessId}` projection, then update the public directory, homepage, business detail, follow, chat and related readers. Until then, business discovery will be blocked by design.
2. Migrate existing `publicProfiles` documents that contain private profile fields; old documents will not be visible to other people until sanitized.
3. Restore Friends-only profile access only after a trusted projection writer and per-field visibility tests exist.
4. Confirm the actual Admin category/announcement schemas and validate every Admin writer before tightening those Admin-only write branches.
5. Confirm the actual call UI writes `endedAt` on every ended transition; otherwise the stricter rule will intentionally reject that transition until the writer is corrected.
6. Move `ownerEmail` out of business documents and update Admin review readers to use private `users/{ownerId}` data, then consider whether owner-only business reads can be broadened through the sanitized projection.
7. Add abuse controls for anonymous support submissions (for example, a trusted backend with rate limiting). Firestore rules alone do not provide robust per-IP rate limiting.
8. Resolve the Firebase project mismatch and ensure the reviewed rules are mapped to the intended project only after explicit release approval.

### Validation status
- A local static delimiter-balance check passed for the v2 text.
- This is **not** a Firestore Rules compiler check, Emulator test, integration test or security certification. No Emulator tests were run. No Firebase rules were deployed and no production files/settings were changed.
