# Secondary Firestore Collection Write-Surface Audit

**Status:** static client-source inventory on production branch; review document only.
**Source branch inspected:** `rebuild/gbd-clean-start`
**Review branch:** `review/education-autocomplete-only`
**Production impact:** none. No source code or deployed rules changed.

## Purpose

The account/profile matrix covers the member identity path. This audit records other important Firestore write surfaces that must be included before declaring the deployed rules compatible with the website.

This is a client-code inventory, not proof that any operation is accepted or rejected by the currently deployed rules. The exact live-production rules source is still not available in the repository.

## Confirmed write surfaces

| Feature / source | Collection paths observed | Operations observed | Main compatibility checks |
|---|---|---|---|
| Community feed — `community.html` | `communityPosts` | Create post with author identity, text, optional uploaded image, publication status and timestamp | Signed-in author binding; allowed fields; text/media limits; published status; timestamp |
| Business application — `businesses.html` | `businesses` | Create listing; load own listings by `ownerId` | Owner binding; initial status must be controlled; allowed business fields; review/approval workflow |
| Business profile — `business.html` | `businesses` | Owner updates profile/cover photos, gallery and deletes photos; owner follows business via `follows` create/delete | Owner-only update; gallery bounds; photo field types; follow document ID and owner checks |
| Business activity — `business.html` | Business activity/post collection (exact path must be confirmed from full handler) | Owner publishes text/photo activity after business approval | Approved-business gate; author/owner binding; media and text limits; collection path and status |
| Member settings — `settings.html` | `users/{uid}`, `publicProfiles/{uid}`, online-status preference path | Display-name save; privacy preference; sound preference; account deletion support request | Owner update allowlist; nested preferences; public projection update; presence path; support request schema |
| Messaging — `messages.html` | `conversations/{id}`, `conversations/{id}/messages/{messageId}`, `reports` | Conversation creation/update; message create; read counters; typing; wallpaper; block list; report; message deletion | Participant-only reads/writes; sender identity; recipient checks; immutable participants; allowed state transitions; soft-delete authorization; report ownership |
| Voice/video calls — `messages.html` and `rebuild/gbd-calls.js` | `calls/{id}`, `calls/{id}/signaling/{signalId}` | Call create; status transitions; signaling create/update; end/reject/accept transitions | Caller/callee binding; valid participant state transitions; signaling sender/recipient; prevent arbitrary status changes; timestamp and duration validation |
| Admin moderation — `admin/review.html` | `businesses`, `reviews`, `supportReports`, `accountControls`, `adminActivity` | Business approval/rejection/verification; review status; support replies/status; account disable; admin activity log | Admin identity and role; field allowlists; immutable audit history; no member self-escalation; controlled status transitions |

## High-priority risks identified

1. **Business creation and approval boundary:** a listing must not be able to self-assign `approved` or `verified` from a member client. The review workflow must be the only permitted path for privileged state changes.
2. **Messaging transaction breadth:** `messages.html` updates conversation metadata, message documents, unread counters, typing state, and call signaling. These are distinct rule surfaces; a broad participant write rule could allow unsafe field changes.
3. **Call lifecycle:** call creation, acceptance, decline, ending, and signaling must be tested as separate transitions. A participant should not be able to change the other participant, bypass a state transition, or write signaling as another user.
4. **Settings profile duplication:** settings writes both private and public profile documents. Its payload must remain consistent with the member profile projection and privacy model.
5. **Admin audit failure handling:** `logAdminActivity()` catches and logs failures. A moderation action can succeed even if its audit log write fails; determine whether this is acceptable or whether privileged actions should require an audit record.
6. **Admin report reply history:** the external email can be sent before the Firestore reply-history update. If the update is denied, the email is sent but the app may not record it. Test and make the UI accurately report this partial outcome.
7. **Business follow deletion:** both follow creation and deletion need ownership checks. A user may delete only their own follow record.
8. **Community posts:** verify whether author identity and status are server-controlled by rules; do not rely solely on client-side form restrictions.

## Next emulator suites required

### Business and community
- [ ] Member creates a pending business listing with ownerId equal to auth UID.
- [ ] Member cannot create a listing already marked approved or verified.
- [ ] Member cannot edit another owner's listing.
- [ ] Owner can update permitted business photos and gallery only within limits.
- [ ] Owner cannot change protected review/verification fields.
- [ ] Admin can approve/reject/verify; non-admin cannot.
- [ ] Member creates a community post with matching userId.
- [ ] Member cannot create a post as another user or forge privileged publication state.
- [ ] Member can delete/edit only according to the intended post policy.

### Messaging and calls
- [ ] Only conversation participants can read or write conversation metadata.
- [ ] Message senderId must equal authenticated UID.
- [ ] A participant cannot send a message to a conversation they do not belong to.
- [ ] Unread counters and typing state can only be changed for the authenticated participant.
- [ ] Block list updates affect only the authenticated user's own user document.
- [ ] Report creation binds reporterId to auth UID.
- [ ] Message deletion/soft deletion follows the intended sender/admin policy.
- [ ] Only call participants can read or update a call.
- [ ] Caller creates a call with callerId equal to auth UID.
- [ ] Callee can accept or reject only a ringing call addressed to them.
- [ ] Caller/callee cannot overwrite each other's identity or call state.
- [ ] Signaling senderId equals auth UID and recipientId is the other call participant.
- [ ] Call state cannot move backward or skip permitted transitions.
- [ ] A third party cannot create, read, or modify call signaling.

### Settings and administrative actions
- [ ] Member updates only their own allowed preference fields.
- [ ] Member display-name change updates private and public profiles consistently.
- [ ] Member cannot write admin-only account controls or admin activity.
- [ ] Admin moderation changes require the configured admin identity/claim.
- [ ] Support report updates are limited to permitted admin fields.
- [ ] Admin action and audit-log failure behavior is explicitly tested.

## Important limitation

The source inventory above is based on the client files inspected. It is not an exhaustive claim about every collection or every nested handler in the repository. The messaging page is especially large and contains additional write paths beyond the examples listed here. Before final rules validation, extract every write call and payload from all relevant source files and map it to the exact deployed rules.

## Safe next sequence

1. Obtain the exact currently deployed Firestore rules from Firebase Console or the deployment source and preserve them unchanged.
2. Use those rules as the isolated emulator baseline.
3. Expand the test suite to include the business, community, settings, messaging, calls, and admin scenarios above.
4. Record actual pass/fail results; do not infer them from source inspection.
5. Prepare any fixes on the review branch only. Production remains untouched until explicitly approved.
