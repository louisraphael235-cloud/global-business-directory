# GBD engineering audit and recovery plan

Date: 2026-12-11
Working branch: overhaul/messaging-and-site-audit
Production branch: main (must remain unchanged during this work)

## Scope and safety
- Preserve existing member accounts, profiles, business listings, posts, reviews, and conversation history.
- Do not delete, reset, or migrate production data without a separately reviewed migration plan.
- Do not deploy to the live Firebase Hosting channel from this working branch.
- Treat a feature as verified only after a reproducible test; repository inspection alone is not live verification.

## Confirmed repository findings

### Firebase deployment
- `firebase.json` configures Realtime Database rules through `database.rules.json`.
- `firebase.json` does not currently declare a Firestore rules file or Firestore indexes file.
- `database.rules.json` is for Realtime Database presence and presence preferences. It does not secure Firestore conversations.
- The repository tree contains no `firestore.rules`, `firestore.indexes.json`, or Cloud Functions source directory.
- Hosting deploy workflow targets `main` and deploys to the live Firebase Hosting channel. Do not push this working branch to `main`.

### Messaging implementation
- `messages.html` is approximately 273 KB and 2,054 lines, with a large inline module and accumulated style overrides.
- Inbox query: `conversations` filtered by `participants array-contains current uid`.
- Message history query uses `conversations/{conversationId}/messages`.
- Member conversation IDs are deterministic from the sorted pair of participant UIDs.
- Business conversation IDs are currently formed from business ID plus customer UID.
- Text and media sends now use `persistOutgoingMessage()` to batch the message document with conversation preview/time and recipient unread-count updates. Media upload to Cloudinary remains a separate external step before the Firestore batch.
- Message receipt updates (delivered/read), typing, archive, mute, pin, saved messages, edits, deletion, forwarding, and call records write directly to Firestore.
- The UI itself displays a Firestore permissions warning when the inbox listener fails.

### Other Firebase-backed areas sampled
- Account/profile: `account.html`, `member.html`
- Business pages: `business.html`, `businesses.html`
- Feed: `home.html`
- Notifications: `notifications.html`
- Settings: `settings.html`
- Presence: `presence.js` uses Realtime Database.
- Auth/session guard: `auth-guard.js`.

## Messaging risks to resolve before release

1. **Firestore rules are not in this repository.** The actual deployed rules must be inspected and reviewed. A safe replacement must authorize conversation reads and writes only for participants, validate message sender identity, and protect unrelated user/business documents. Do not deploy broad allow-all rules.
2. **Paired message/metadata writes — corrected on the review branch.** Ordinary text/media sends and forwarded messages now batch the message document with conversation preview and unread-count updates. Missed-call history similarly batches the event with the preview. These batches are atomic at the Firestore write level but still require the deployed rules to authorize every write. Retry/idempotency and live two-account behavior remain to be tested.
3. **Conversation creation race — corrected on the review branch.** Member/business conversation creation now uses a transaction with create-if-absent behavior, preserving an existing conversation. Live concurrency behavior still needs a two-account/device test.
4. **Business and member conversation identity differ.** Document the intended unique key and participant model; enforce the same participant authorization model for both.
5. **Receipt writes occur from the message renderer.** Ensure they are idempotent, rate-conscious, and only update the current user's receipt state.
6. **Message actions are numerous.** Every write path (edit, delete, forward, saved, archive, pin, mute, typing, wallpaper, receipts, call events) needs permission tests, not just the send button.
7. **External media upload is separate from Firestore.** Validate file type/size, handle upload failures and orphaned uploads, and ensure stored URLs are constrained to the intended Cloudinary account.

## Planned implementation sequence

### Phase A — messaging contract and rules
- Map all Firestore reads/writes in the messaging module and other pages that touch conversations/messages/calls/reports.
- Obtain the currently deployed Firestore rules and indexes; compare them with actual code access.
- Define participant, sender, recipient, business-owner, unread-count, and receipt invariants.
- Add automated tests for authorization: participant allowed; non-participant denied; sender spoofing denied; cross-conversation access denied.

### Phase B — messaging reliability
- Continue reviewing conversation ID consistency across all entry points; member/business creation now uses transaction-based create-if-absent semantics.
- Text/media, forwarded-message, and missed-call event persistence now batch their related Firestore metadata writes; verify the exact rules authorize each batch.
- Make send retries safe and avoid duplicate messages after network interruptions.
- Improve error handling so the UI distinguishes "message saved, inbox metadata delayed" from "message not saved".
- Test two-way member messaging and customer-to-business messaging, including sign-out/sign-in persistence.
- Preserve existing capabilities while validating each action individually.

### Phase C — whole-site audit
- Check authentication/session flows, profile synchronization, business ownership and approval, listing creation/editing, feed/posts, reviews, follows, notifications, settings, admin controls, presence, PWA/service worker, and mobile layouts.
- Map every collection to the pages and authorization requirements that use it.
- Add regression checks for primary journeys and fix root causes rather than accumulating CSS/JS overrides.

### Phase D — release
- Run static checks and browser/device tests where available.
- Review the diff and migration impact.
- Deploy only after the release checklist passes and the owner approves the production release.
- Verify production health after deployment; keep a rollback path.

## Current verification limits
- GitHub source is accessible; the live Firebase Console Firestore rules and live account sessions are not accessible from this repository inspection.
- No claim is made that the live messaging system has been fixed or tested yet.


## Expanded site data map (source inspection)

The following collection references were found in the sampled application pages. This is an inventory, not a complete rules specification; each operation still needs field-level review.

| Area | Firestore collections referenced |
|---|---|
| Account/profile | `users`, `publicProfiles`, `usernames` |
| Member profile | `publicProfiles`, `businesses`, `usernames`, `users` |
| Home/feed | `publicProfiles`, `businesses`, `posts`, `communityReports`, `users` |
| Business details | `reviews`, `businesses`, `follows`, `posts` |
| Business directory | `businesses`, `follows`, `reviews`, `posts` |
| Member discovery/connections | `publicProfiles`, `follows`, `posts` |
| Community | `publicProfiles`, `communityPosts`, `communityReports`, `users` |
| Notifications | `publicProfiles`, `follows`, `conversations`, `posts`, `businesses` |
| Settings/support | `users`, `publicProfiles`, `supportReports` |
| Admin members | `publicProfiles`, `users`, `accountControls`, `businesses` |
| Admin community | `adminActivity`, `communityPosts`, `communityReports` |
| Admin review | `adminActivity`, `businesses`, `reviews`, `supportReports`, `accountControls` |
| Admin settings/activity | `adminActivity`, `directoryCategories`, `siteAnnouncements` |
| Contact/support | `supportReports` |
| Calls/session guard | `calls`, `accountControls` |
| Presence | Realtime Database: `presence`, `presenceSettings` |

## Site-wide risks to include in the audit

- The Firebase Hosting workflow deploys the live site when `main` receives a push. Work must stay on the isolated branch until reviewed.
- The project is a static multi-page application with inline Firebase modules rather than a visible shared application/service layer. This increases the chance of inconsistent validation and duplicated logic across pages.
- The messaging page has extensive feature coverage; its issue is not simply a missing chat UI. The send, metadata, receipt, and authorization paths must be tested as a connected system.
- Admin pages write to privileged collections (including account controls, verification/review records, and audit activity). Their authorization must be enforced by trusted security rules, not only by hiding admin links in the browser.
- Profile and public-profile data are written by more than one page. Profile synchronization needs a single documented schema so the inbox can resolve identity consistently.
- A separate messaging demo page explicitly labels itself preview-only. It must not be mistaken for the live Firebase-backed messaging implementation.


## Additional identity and admin-security findings

- `account.html` writes a private `users/{uid}` document and a public `publicProfiles/{uid}` document. The public-profile username reservation uses a Firestore transaction over the `usernames` collection.
- `member.html` separately synchronizes `publicProfiles/{uid}` from the private user profile. This is a second profile-write path; both need to preserve the same field contract and avoid overwriting public-only fields.
- The admin browser guard contains a hard-coded administrator UID and redirects other signed-in users. This is useful as a navigation/session gate but is not a security boundary. Firestore rules must independently authorize every privileged admin write and read.
- `messages.html` resolves member identities from `publicProfiles/{uid}`, while conversation metadata stores participant names at conversation creation. A profile rename can therefore leave older conversation labels stale unless display identity is refreshed independently of historical message sender names.
- The admin collection set includes `accountControls`, `adminActivity`, `directoryCategories`, and `siteAnnouncements`; these need explicit admin-only policy and audit-field validation.

## Immediate engineering priority

**Historical planning note:** before changing the large messaging module, the audit recommended documenting the data contract and test matrix and avoiding a wholesale page replacement. The current review branch has instead applied incremental, isolated fixes while preserving the existing UI. A dedicated messaging service module remains a possible later refactor, not a prerequisite for the current rules review.


## Working-branch code changes (not yet released)

- `messages.html` now uses a shared `persistOutgoingMessage` helper for ordinary text and media sends. The helper creates the message and updates the conversation preview/time/unread count in a single Firestore write batch, preventing the former partial-success state for those two send paths.
- Member and business conversation creation now use Firestore transactions with create-if-absent behavior. An existing conversation document is returned rather than being overwritten by a competing first-contact request.
- These changes are committed only to `overhaul/messaging-and-site-audit`. They have not been deployed to production and have not yet been verified against the live Firestore rules or real user accounts.
- Forwarding now batches the forwarded message with conversation preview/unread updates. Edits/deletes, read/delivery receipts, typing, saved messages, archive/pin/mute, and wallpaper remain separate write paths and still require field-level authorization tests. Missed-call events use a batch with the preview but remain blocked until a dedicated strict rules branch is added. Do not describe the entire messaging system as fixed.


## Preservation check on the working branch

A source-level comparison of `messages.html` against `main` found:
- All 105 existing named functions remain present.
- No existing HTML element IDs were removed.
- One helper function, `persistOutgoingMessage`, is present on the working branch and is used by both text and media send handlers.
- The branch has one duplicated HTML ID, `backToInbox`; this duplication was already present on `main` and was not introduced by this change. It should be corrected during the UI audit.
- This is a structural comparison only. It does not replace browser testing, Firebase authorization tests, or a real two-account delivery test.


## Implemented on the isolated branch

- Text and media sends use the shared `persistOutgoingMessage` helper. It writes the message document and conversation preview/unread count in one Firestore write batch, avoiding the previous partial-success state where the message could exist but the inbox preview update failed.
- Member and business conversation creation use Firestore transactions with create-if-absent behavior, reducing duplicate/race creation on simultaneous first contact.
- The inbox listener now starts before optional followed-member shortcuts are loaded. If the `follows` query is denied or unavailable, the inbox subscription is no longer skipped as a side effect.
- Optional sound preferences and followed-member shortcuts now fail independently and do not prevent the main inbox from starting.
- All work remains on `overhaul/messaging-and-site-audit`; no production deployment has been triggered.

## Automated check result

**Historical check note (superseded):** an earlier run reported site-wide validation failures in other pages. Subsequent branch fixes were checked successfully; the latest recorded `GBD Site Checks` run is #123 (success, on documentation commit `f481491`). Workflow success is repository-level validation only, not live Firebase, Worker, or Android device testing.

## Release blockers still open

- The live Firestore security rules are not in this repository, and the GitHub connection does not provide Firebase Console rule access. The live rules must be exported/reviewed before any messaging release; do not replace them with permissive rules.
- The two real accounts must complete a two-way send/receive test after the rules are confirmed. Static checks cannot prove delivery to a live signed-in device.
- Browser/device tests for media, read receipts, calls, push notifications, and Android lifecycle are still pending.


## Site-check recovery completed

- Corrected malformed shared theme-initializer closures on `community.html`, `contact.html`, `member-connections.html`, `admin-activity.html`, `admin-app.html`, `admin-members.html`, `admin-profile.html`, `admin-settings.html`, `business.html`, `about.html`, and `admin-community.html`.
- Corrected a missing false branch in the admin community notice helper that caused a JavaScript syntax error.
- Updated the static validator to recognize JavaScript-built URL attributes as dynamic instead of treating fragments such as `'+profileData.profilePhoto+'` as literal filenames.
- Re-ran the GitHub Actions site check on the branch. Latest run #66 completed successfully: all HTML pages, inline scripts, and local references passed the current static checks.
- This is a static validation pass only. It does not establish live Firestore permissions, account-to-account message delivery, browser call functionality, or production readiness.


## Latest verification update — 2026-12-11

- Branch head: `f65e20a4f18da65ec1e3c22649ad52ed0ee762e2`.
- GitHub Actions run #67 (`GBD Site Checks`) completed successfully. Its `static-site-checks` job and the HTML/inline-script/local-reference validation step both completed successfully.
- This supersedes the earlier recorded failed static run and the intermediate run #66.
- The source review confirms `firebase.json` still configures only Realtime Database rules. It does not configure `firestore.rules` or Firestore indexes. This is intentionally not changed until the actual live Firestore rules and collection access model are reviewed.
- The static pass does not test Firestore authorization, account-to-account delivery, Cloudinary upload, push delivery while the app is closed, or WebRTC call controls. These remain release checks.


## Authentication and session-gate review

- The shared `auth-guard.js` hides protected pages until Firebase token state is checked, redirects signed-out visitors to the sign-in page, and checks `accountControls/{uid}` for disabled/suspended/removed accounts.
- The public entry page and informational pages are explicitly allow-listed. The shared guard redirects authenticated users away from the entry page to `home.html`.
- The guard also applies an idle/background session lock and centralizes secure sign-out.
- `home.html`, `messages.html`, `settings.html`, and `notifications.html` also have their own Firebase auth listeners. This creates duplicated client-side gating; the shared guard should remain the authority for page access while page listeners should handle page data only.
- The browser-side guard is not a substitute for Firestore rules. A user can bypass front-end navigation, so every private collection must remain protected server-side.
- `index.html` is the public entry/discovery surface and has an auth-state listener, while the protected `home.html` is the signed-in member area.

## Authentication issues still to test

- Directly open protected URLs in a signed-out browser and verify the page never flashes protected content before redirect.
- Verify a disabled account is signed out and cannot continue reading private Firestore data.
- Verify sign-out and account switching clear the previous session and do not show stale cached private content.
- Verify idle/background locking behaves as intended on Android without interrupting an active call or long upload.

## Live Firestore rules reviewed — 2026-12-11

The user supplied the currently deployed Firestore rules for review. They have not been edited or published. Comparison against the working-branch `messages.html` identified these concrete mismatches:

- **Mark unread is denied:** the UI writes the current user's `unreadCounts.<uid>` to at least `1`. The `validUnreadCountsChange()` rule permits the current user's own unread count only when it becomes `0`; the other permitted change is incrementing the other participant's count by exactly one. The safe intended policy is to permit the current participant to set their own count to `1` only when it was previously `0`, while preserving the recipient-increment rule.
- **Missed-call message documents are denied:** `recordMissedCallInDM()` writes `callEvent`, `callAudienceUid`, `callDirection`, `callPeerName`, `callType`, `callStatus`, and `callId`. The message-create rule's `keys().hasOnly(...)` list rejects those fields, so missed-call entries cannot be written. Any rule exception must validate the linked call document, require the caller/callee to be a participant, require the event audience to be the signed-in user, and constrain the event to a genuinely missed/ended call. **Superseded by the 2026-12-11 branch correction:** the current writer uses the signed-in participant's UID for `senderId` and `callAudienceUid` on each participant's own event. The dedicated strict call-event rule is still required because the normal message allowlist rejects the event-only fields.
- **Sender-name length can reject a message:** **Resolved on the review branch:** ordinary sends, forwarding, and missed-call events cap fallback sender names at 100 characters. Keep the corresponding server-side length validation.
- **Normal send path is otherwise aligned at the field level:** `persistOutgoingMessage()` writes `senderId`, `senderName`, `text`, and `createdAt`, with the optional reply/media fields already covered by the rules. It batches the message write with the conversation preview and recipient unread increment, which matches the allowed conversation update shape.
- **Conversation creation shapes match the current rules:** business conversations omit `conversationType` and validate against an approved business owner; member conversations set `conversationType: 'member'`, empty `businessId`, and require the target public profile. Both include the required participant/name/preview/timestamp fields.
- **Reviewed operations that match the current rules:** delivery/read receipts add only the signed-in participant to `deliveredTo`/`readBy`; save toggles add/remove only the signed-in UID in `savedBy`; edits update `text`, `edited`, and `editedAt`; delete-for-everyone uses the allowed deletion fields; typing/archive/mute/pin are per-user list changes; wallpaper changes update both wallpaper and timestamp; forwarding includes the permitted forwarded metadata and media fields.
- **Call event exception needs careful design:** do not broadly add arbitrary call fields to the normal message schema. Keep normal messages strict and add a separately validated call-event branch, or store call events in a separate collection with its own policy.

No live rule changes have been made. Before a corrected ruleset is published, run it through the Firebase Rules compiler/emulator and verify the normal member-to-member and member-to-business send/receive flows, mark-unread/read, missed-call entries, and both participants' receipt updates. Production remains unchanged.

- Historical implementation note: sender-name fallback truncation was first introduced for ordinary sends and forwarding in commit `640e06b2bbea52eba9a5ca69770e4a2418ad5343`. The current review branch also applies the 100-character cap to missed-call event sender names. Later workflow checks supersede the in-progress status recorded at the time of this note.


## Missed-call writer hardening and check #81 — 2026-12-11

- Updated `recordMissedCallInDM()` so each participant's call-history event uses the authenticated participant's UID as `senderId`, and a normalized sender name truncated to the existing 100-character rule limit. This fixes the client-side identity mismatch for the callee's event copy.
- Added `FIRESTORE-RULES-PROPOSAL.md` as a review document. It records the precise unread-count change and the strict validation required for a missed-call event branch. It is deliberately not a deployable replacement because the full original Firestore rules are not stored in this repository.
- GitHub Actions run #81 for commit `4a46e56ff70d1b40dc03c0ce0ebda8908044aa44` completed successfully: the static HTML, inline-script, and local-reference checks passed.
- **This does not make missed-call history writes work yet.** The live message-create rule still rejects the call-event fields until the exact deployed Firestore rules are safely amended and emulator-tested.
- No production site deployment, Firebase rules publication, or `firebase.json` Firestore configuration change was made.


## Additional call-lifecycle finding — 2026-12-11

- In `startLiveCall()`, call-document creation is raced against a 20-second timeout. If Firestore's `addDoc()` takes longer than 20 seconds but later succeeds, the timeout branch has already rejected and the resulting document reference is discarded. Because `activeCallId` was not assigned, the catch handler cannot mark that late-created call as ended. The call can remain in `ringing` and appear as a stale incoming call to the recipient.
- This is a client-side lifecycle race found by source inspection; it is not evidence that it has occurred in production.
- Before release, retain the original creation promise and attach late-success cleanup: if the timeout has fired by the time the promise resolves, immediately transition that specific call document to `ended` (subject to the existing calls rules). Also test delayed network responses and ensure a timed-out call never rings later.
- No code or production behavior was changed for this finding in this audit step.


## Late call-creation cleanup implemented — 2026-12-11

- Updated `messages.html` so the call-creation promise checks whether the 20-second timeout has already fired. If Firestore creates the call document after that timeout, the client immediately attempts to set that exact call document to `ended` and logs cleanup success/failure.
- This addresses the previously documented late-resolution race at the client level. Cleanup still depends on the deployed calls rules allowing the authenticated caller to end their own call. A rules denial or lost connection can still prevent cleanup, so a server-side expiry mechanism would be the stronger long-term safeguard.
- Commit: `f9ef9ee0b6727c41ad776c0c05c74e8a2ca994c9`.
- Not yet browser-tested with simulated latency or verified against the live Firestore rules. No production deployment or Firebase rules change was made.


## Missed-call history consistency finding — 2026-12-11

- Historical finding: `recordMissedCallInDM()` originally performed the call-event message write and conversation preview update as two independent writes. A failure between them could leave message history and inbox preview inconsistent.
- The strict normal-message allowlist still rejects the call-event-only fields, so this remains blocked pending a dedicated validated rule branch. Do not loosen the normal message allowlist.
- **Implemented on the review branch:** the event document and conversation preview are now committed in one Firestore write batch. Once the complete deployed rules are available, authorize both writes with a dedicated rule branch that validates the referenced call document and authenticated audience; test caller and callee copies, duplicate delivery, and partial-network failure in the emulator.
- This is a source-level reliability finding, not a claim that partial call events have occurred in production. No live rules, production files, or deployment settings were changed.


## Service-worker stale-code cache finding and mitigation — 2026-12-11

- The service worker previously used cache-first handling for every same-origin non-navigation GET request. This included JavaScript and CSS, so an installed phone could continue running an old cached application script or stylesheet after a deployment, until the cache name was manually changed or the cache was otherwise cleared. This can make a correctly deployed fix appear not to have reached the user's phone.
- Updated `service-worker.js` on the working branch: script and stylesheet requests now use network-first behavior, refresh the cache after a successful network response, and fall back to a cached copy only when offline. Other static assets retain cache-first behavior. HTML navigation remains network-only with the existing offline fallback, so private HTML is not cached.
- Commits: `a4965578cd138fbc18e06cd0a5c33162d71cd087` (initial change), followed by `b9b9ac79bc05b781ce1776f084aaadfd68ab401a` (corrected extension matcher).
- Still requires browser/service-worker testing on Android: verify online deployment refresh, offline fallback, and activation/update behavior. No production deployment was made.

## Notification click routing review

- The service worker previously focused an existing GBD tab only when its URL exactly matched the notification target. If the member already had GBD open on another same-origin page, or on a different conversation query string, clicking the notification opened another tab instead of reusing the existing app tab.
- Updated `notificationclick` to navigate an existing same-origin GBD window to the validated notification URL and focus it; if navigation fails because the tab closes, it tries another matched window and finally opens a new window.
- This is a tab-routing reliability fix, not proof that push delivery itself works. Actual Android notification delivery, closed-app behavior, and Worker delivery still require device testing. The Cloudflare Worker source is not in this repository, so its payload generation and subscription persistence cannot be fully audited here.

## In-app Alerts centre message filtering

- The message-alert builder calculated the signed-in user's unread count for each conversation but ignored it, creating a “Message from…” alert for every conversation with a last message, including fully read conversations.
- Updated the builder to include a conversation message alert only when the current user's unread count is greater than zero. This keeps the Alerts centre focused on unread messages; it does not change message storage, delivery, or push notification behavior.

## TURN credential endpoint exposure finding — 2026-12-11

- Source inspection of `messages.html` found the Metered TURN credentials endpoint is called directly from the browser and includes the Metered API key in client-side JavaScript. Anyone who can load the page can inspect that value; minification or hiding it in a variable would not protect it.
- Treat this key as exposed. Check Metered's dashboard for key restrictions, usage controls, and rotation options. If the key grants access beyond issuing the intended TURN credentials, rotate it. Do not paste the key into chat, commits, screenshots, or public issue reports.
- The durable fix is to move the credentials request behind a trusted server endpoint (for example, the existing Cloudflare Worker) that authenticates the signed-in user, applies rate limits, and returns only short-lived TURN credentials. Keep the existing Metered account; do not create a new one.
- The Cloudflare Worker source is not present in this repository, and the current code does not establish whether Metered supports the exact server-side flow or key restrictions. Therefore no speculative client rewrite was made. This requires checking the Metered account settings and Worker implementation before changing the live call path.
- No production files, Metered settings, keys, or deployment settings were changed.

## Background message notification reliability and response handling — 2026-12-11

- The page previously used the page-context `new Notification(...)` constructor for background message alerts. This is less reliable on mobile/PWA contexts than asking the active service worker to display the notification.
- Updated the background alert path to await `navigator.serviceWorker.ready` and call `registration.showNotification()`, including the conversation URL and notification metadata so the service worker's notification-click handler can route to the correct conversation.
- Also hardened the `/notify-message` response handling: the client now checks both HTTP success and the Worker's JSON `success === true` flag. Previously an HTTP 200 response with `success:false` could be silently treated as accepted.
- Commits: `73521f1` (response validation) and `fb15960` (service-worker display path).
- GitHub Site Checks passed for #109 and #111. These are repository checks only; they do not prove Worker delivery, Android background delivery, or closed-app delivery.
- No production deployment or Worker change was made.

## Forwarded message write consistency — 2026-12-11

- Forwarding previously wrote the forwarded message document and updated the conversation preview/unread count as two separate Firestore operations.
- A failure between those operations could leave a forwarded message in history while the inbox preview and unread count remained stale.
- Changed forwarding to create the message reference and commit the message plus conversation update in one Firestore batch. The recipient unread increment and preview now commit atomically with the forwarded message.
- This uses the same Firestore batch pattern as ordinary text/media sends. It remains subject to the deployed Firestore rules allowing the existing forwarded-message fields and conversation update.
- No production deployment or live Firestore rules change was made.

## Missed-call history write consistency — 2026-12-11

- `recordMissedCallInDM()` previously wrote the missed-call event message and then separately updated the conversation preview/timestamp.
- Changed the writer to commit both operations in one Firestore batch, matching the atomic persistence pattern used by ordinary and forwarded messages.
- Corrected the rules proposal to reflect that the review-branch writer already uses the authenticated participant as `senderId` and `callAudienceUid`, with a sender name capped at 100 characters. The dedicated event rule remains necessary; the current strict normal-message allowlist rejects the call-event fields.
- This batch remains subject to authorization for both writes. It has not been validated against the exact deployed rules because the complete live rules source is not in the repository.
- No production deployment or live Firebase rules change was made.
