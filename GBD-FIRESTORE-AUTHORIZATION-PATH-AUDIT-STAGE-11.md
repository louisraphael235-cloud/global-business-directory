# GBD Firestore authorization-path audit — Stage 11

**Date:** 13 December 2026  
**Branch:** `gbd-isolated-firebase-dec13`  
**Status:** read-only source/configuration audit. No rules, application code, Firebase data, credentials, or deployments changed.

## 1. Executive finding

**The upload-broker authorization path is not yet verified, but a least-privilege path worth testing has been identified: use the authenticated member's Firebase ID token for narrowly scoped Firestore REST reads, so Firestore Security Rules evaluate the request as that member.**

This avoids introducing a privileged Firebase service-account credential into the Cloudflare Worker for ordinary business-owner and conversation-participant checks. It is only a candidate design: the required Firestore rules do not currently exist in the inspected repository, the complete deployed rules export is unavailable, and no isolated-project REST authorization test has been run.

Do not use a client-supplied owner ID, participant list, role, or status as proof. The Worker must derive UID from a verified Firebase ID token and ask Firestore for authoritative records under rules that constrain the caller.

## 2. Confirmed repository/configuration facts

1. The isolated branch contains `database.rules.json`, which is **Realtime Database** rules. It denies root reads/writes and allows narrowly scoped `presence/{uid}` and `presenceSettings/{uid}` access. It is not a Firestore rules file.
2. The inspected repository tree contains no `firestore.rules` or `firestore.indexes.json` file.
3. The current `firebase.json` configures Realtime Database rules and Hosting only. It has no Firestore rules or indexes deployment configuration and no Firestore Emulator configuration.
4. `FIRESTORE-RULES-PROPOSAL.md` explicitly states that only a default locked rules snippet was supplied and that the complete deployed Firestore rules export has not been verified.
5. Existing Firestore inventory and compatibility notes identify numerous collections and write paths, including users, publicProfiles, usernames, posts, communityPosts, businesses, reviews, follows, conversations/messages, calls/signaling, reports, supportReports, accountControls, adminActivity, directoryCategories, and siteAnnouncements. These are source-derived inventories, not proof of deployed permissions.
6. `firebase-config.js` initializes the isolated project `gbd-rebuild`. Its `getGbdAdminApp()` helper only initializes another Firebase **client SDK app instance** with the same public web configuration. It does not use the Firebase Admin SDK and does not grant administrative privileges. The helper name must not be treated as evidence of trusted server authority.
7. Existing call/notification security design notes say the notification Worker forwards the caller's Firebase ID token to Firestore REST. That means those reads are subject to that user's Firestore Security Rules; this behavior should be tested separately and must not be assumed to have privileged access.

## 3. Candidate authorization flow for the upload Worker

### Step A — authenticate the request

- Client sends its Firebase ID token in the Authorization bearer header.
- Worker verifies the token signature using Google's published signing keys and validates `kid`, issuer, audience, expiry, issued-at, and non-empty UID.
- Worker derives UID only from the verified token.
- Reject disabled/deleted accounts according to the chosen account-control policy. Token verification alone does not automatically prove the account is currently allowed to upload if the app uses a separate accountControls document.

### Step B — check target access using the same user's token

For a business upload:
- Worker fetches the exact `businesses/{targetId}` document from the isolated Firestore project using the user's Firebase ID token.
- Firestore rules must allow the authenticated owner to read their own business record and deny other users from reading private pending/rejected records as policy requires.
- Worker independently checks the returned record's `ownerId == verifiedUid` and allowed business status.
- Caller-supplied owner ID is ignored.

For conversation media:
- Worker fetches `conversations/{targetId}` using the user's token.
- Rules must allow participant reads only.
- Worker independently verifies the stored participants contain the verified UID and that the conversation's current policy permits this media purpose.
- For shared wallpaper, authorization and ownership remain blocked until the product decides whether wallpaper is shared or per-user.

For member-owned profile/media:
- Worker uses verified UID as the target identity; it does not accept an arbitrary member UID from the client.
- If the requested operation targets another user's profile, deny it unless a separately documented workflow authorizes it.

### Step C — issue and complete a grant

- Only after the Firestore read and policy check succeeds does the Worker create a short-lived, purpose-bound grant in transactional Durable Object storage.
- Completion verifies the actual Cloudinary asset server-to-server and consumes the grant atomically.
- If Firestore or Durable Object access fails, the Worker fails closed and issues no grant.

## 4. Why this is the preferred first test

**Advantages**
- No Firebase service-account private key needs to be stored in the Worker for these user-authorized reads.
- Firestore evaluates the request under the same user identity that requested the upload.
- Business ownership and conversation membership can be checked against current database records rather than caller-supplied claims.
- The model aligns with the existing notification Worker pattern already documented in the repository.

**Limitations**
- It works only if Firestore rules permit the exact required document reads while denying unauthorized users.
- Rules and data schema must be complete and consistent. The current rules export is missing.
- A user-token read does not grant admin access and should not be used for admin-only operations.
- Account disablement, business state, participant removal, and ownership transfer must be checked at authorization time.
- Firestore REST behavior, token acceptance, rules evaluation, error mapping, and latency must be verified in the isolated project.
- The Worker must not log bearer tokens or forward them to Cloudinary.

## 5. Alternative privileged access path — not selected

A service-account/Admin SDK or equivalent privileged Worker credential could read Firestore independently of user rules. This is more powerful and increases blast radius if the Worker or credential is compromised. It would require:
- A dedicated isolated-project service identity, never production credentials.
- Minimum IAM permissions and a documented rotation/revocation plan.
- Explicit application-level authorization checks for every business/conversation read because privileged server SDK access may bypass Firestore Security Rules.
- Secret storage, incident response, audit logging, and tests proving no cross-user access.

Do not choose this route merely to bypass missing or incomplete Firestore rules. Consider it only if a documented requirement cannot be met safely with user-token-scoped reads.

## 6. Required Firestore rules behavior before this path can work

- A member can read their own private user/account-control status fields only as needed; no broad user collection reads.
- A business owner can read their own business document, including private moderation status needed to decide whether editing/upload is allowed. Other users see only approved public business data.
- Conversation reads are limited to stored participants; participant identity is immutable to clients.
- The Worker can perform exact document gets for a known target ID, but no unrestricted collection list/query is granted just for the Worker.
- Admin-only fields and moderation status remain immutable to ordinary members.
- Unmatched collections and operations remain denied.
- Rules must be tested against the actual query shapes used by the app. Rules are not post-query filters.

## 7. Remaining blockers

1. Obtain/export the complete current Firestore rules for the isolated project and confirm whether any rules are deployed there.
2. Confirm canonical current business fields and status values, including owner transfer and pending/rejected/approved behavior.
3. Confirm canonical conversation participants and business/member conversation fields; settle shared wallpaper authorization.
4. Define the accountControls behavior for disabled accounts and prove the Worker can check it without broadening private reads.
5. Confirm whether the isolated Firebase project currently has Firestore enabled and identify the exact database location/ID.
6. Create a candidate Firestore rules file and rules-unit-testing emulator suite only after the actual schemas and policies are reconciled.
7. Test exact-document Firestore REST reads using a synthetic isolated-project user token: owner succeeds, non-owner denied; participant succeeds, nonparticipant denied; disabled account denied by the Worker policy.
8. Separately test the existing notification Worker's user-token Firestore reads; do not assume its required read set is covered by the eventual rules.
9. Confirm whether the Firebase client helper named `getGbdAdminApp()` is used anywhere and rename/remove it only as a separately reviewed code change. This audit does not change it.

## 8. Proposed isolated test matrix

| Test identity/request | Expected result |
|---|---|
| Valid isolated-project user token; user profile media purpose | Grant may proceed for verified UID only |
| Valid token; business document owned by caller; permitted status | Target authorization passes |
| Valid token; business document owned by another UID | Firestore read denied or Worker denies; no grant |
| Valid token; business pending/rejected where upload is disallowed | No grant |
| Valid token; caller is a conversation participant | Target authorization passes for allowed conversation purpose |
| Valid token; caller is not a conversation participant | Firestore read denied or Worker denies; no grant |
| Caller changes body UID/ownerId/participants | Ignored; verified UID and stored Firestore data control |
| Expired/wrong-project/invalid token | 401; no Firestore access and no grant |
| Account disabled according to accountControls | Denied according to documented policy |
| Firestore unavailable or permission denied | Fail closed; no grant |
| Durable Object unavailable | Fail closed; no grant |
| Worker attempts admin-only read using ordinary member token | Denied |

## 9. Stage 11 conclusion

The best first implementation candidate is **user-token-scoped Firestore REST reads**, not a privileged service account. This preserves Firestore Rules as the authorization boundary and avoids placing a high-privilege credential in the Worker. However, the candidate is not approved for implementation until the isolated Firestore rules and schemas are obtained, written, and tested.

**Current status: still blocked.** The next concrete task is to verify the isolated Firestore database and obtain its complete rules export. Do not create speculative permissive rules, write Worker code, or deploy anything as part of this audit.

## 10. Scope and verification

This stage inspected repository files and existing design notes only. No Firebase Console state was accessed. No Firestore rules, indexes, emulator configuration, application code, database records, Worker, Durable Object, secrets, Cloudinary settings, or deployments were changed. No Firestore REST request, emulator test, browser test, or runtime authorization test was performed.
