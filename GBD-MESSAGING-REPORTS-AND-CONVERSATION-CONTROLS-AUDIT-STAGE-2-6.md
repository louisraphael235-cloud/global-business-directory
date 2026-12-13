# GBD Messaging Reports and Conversation Controls Audit — Stage 2.6

Branch: `gbd-isolated-firebase-dec13`
Scope: source inspection only. No application code, Firestore data, rules, Firebase settings, or deployments changed.

## 1. Messaging contact report write

Source: `communication.js`, function `reportContact()`.

The function obtains the peer UID from the active conversation and prompts for a short reason. It creates a document in the top-level `reports` collection with:

| Field | Value / constraint observed |
|---|---|
| `type` | Literal `messaging_contact` |
| `reportedUserId` | Peer UID resolved from the active conversation |
| `reporterId` | Current authenticated UID (`me.uid`) |
| `conversationId` | Active conversation ID |
| `reason` | Trimmed string, truncated to 1,000 characters; required by client prompt |
| `status` | Literal `new` |
| `createdAt` | `serverTimestamp()` |

The UI prevents reporting when no peer UID is available. It does not expose a report-message operation in this function; this is a contact/user report associated with a conversation.

## 2. Admin-side handling and collection separation

Inspected current-branch admin pages:

- `admin/community.html` reads `communityReports`, renders community-post reports, and updates `status`, `reviewedAt`, and `reviewedBy`. Status options are `pending`, `reviewing`, `resolved`, and `dismissed`.
- `admin/review.html` reads and updates `supportReports` for help/support and account-closure requests.
- No read, review, status-update, or resolution handler for the messaging `reports` collection was found in these inspected admin workflows.

Therefore, `reports` (messaging contact reports), `communityReports` (community-post reports), and `supportReports` (support/account requests) are separate collections and must not share assumed schemas or authorization rules.

**Operational gap:** messaging contact reports are created by the client but no matching admin inbox/triage flow was found. The current write sets status to `new`; do not silently map it to the community report status lifecycle. Decide whether to add a dedicated admin queue or retire/replace this reporting path before considering the feature complete.

## 3. Security design for `reports`

Pending product decision on admin handling:

- Permit authenticated report creation only when `reporterId == request.auth.uid`, `type == 'messaging_contact'`, required IDs are non-empty strings, `reason` is a non-empty string of at most 1,000 characters, `status == 'new'`, and `createdAt == request.time` (server timestamp resolution).
- Validate that `conversationId` refers to a conversation in which the reporter is a participant and that `reportedUserId` is the other participant. The conversation's actual participant structure must be checked in the rules design; business conversations also have customer/owner identity fields.
- Deny client reads, updates, and deletes by default. Do not let reporters set review outcomes or read other people's reports.
- Add admin read/update only after the trusted admin custom-claim model is configured and a dedicated admin workflow and status vocabulary are defined.
- Consider duplicate-report/rate-limiting controls; Firestore rules alone are not a robust abuse-rate limiter.

## 4. Correction to Stage 2.4 conversation-control finding

The earlier Stage 2.4 statement that no archive/pin write handlers were found was incorrect. Current `communication.js` contains explicit write handlers in the inbox renderer:

- Archive/restore: `updateDoc(conversations/{id}, { archivedBy: arrayUnion(me.uid) / arrayRemove(me.uid) })`.
- Pin/unpin: `updateDoc(conversations/{id}, { pinnedBy: arrayUnion(me.uid) / arrayRemove(me.uid) })`.
- Mute/unmute: `updateDoc(conversations/{id}, { mutedBy: arrayUnion(me.uid) / arrayRemove(me.uid) })`.
- Mark unread: updates only `unreadCounts.{me.uid}` to a positive count.
- Opening a conversation clears only `unreadCounts.{me.uid}` to zero.

Rules must constrain each array mutation to the authenticated participant's own UID, preserve other participants' values, and prevent arbitrary replacement of these arrays. Unread-count changes must be limited to the caller's own map key. Do not grant unrestricted participant updates to the conversation document.

## 5. Readiness and remaining work

- Messaging report creation schema is now identified, but admin processing is absent/unverified.
- Conversation archive, pin, mute, and own unread-count write paths are now identified.
- Still not tested in the Firestore emulator or browser.
- Still outstanding: exact legacy/current field drift reconciliation, repository-wide residual production Firebase reference scan, rules draft and emulator tests, trusted isolated admin identity, wallpaper ownership decision, and Cloudinary controls review.

No production or isolated Firebase resources were modified by this audit.
