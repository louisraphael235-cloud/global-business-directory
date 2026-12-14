# Isolated GBD Admin-Claim IAM and Pre-Execution Checklist

Status: planning document only. No cloud IAM changes, secrets access, Firebase Auth writes, or deployment are authorized by this document.

## Scope lock

- Firebase project: `gbd-rebuild` only.
- Repository branch: `gbd-isolated-firebase-dec13` only.
- Intended operation: set `admin: true` on the single designated test UID hardcoded in `tools/admin-claim/set-test-admin-claim.mjs`.
- Explicitly excluded: production project `global-business-director-7b2ee`, Hosting, Firestore data, Storage, other user accounts, and production deployment.
- The claim workflow must remain manually dispatched, branch-guarded, project-input-guarded, confirmation-guarded, and protected by the GitHub Environment.

## Service-account design

Use a dedicated service account created inside the isolated `gbd-rebuild` Google Cloud project. Do not reuse a production service account, a personal account, or a general-purpose administrator identity.

Preferred authentication: GitHub Actions Workload Identity Federation with a narrowly scoped provider and service-account impersonation. Avoid a long-lived JSON private-key secret where federation is available. If a JSON key must temporarily be used, store it only as the repository/environment secret `GBD_REBUILD_ADMIN_SERVICE_ACCOUNT_JSON`, restrict access to the protected environment, rotate it after use, and never print or upload it.

### Permission target for IAM review

The operation needs to read the designated Firebase Authentication user and update that user's custom claims. Review whether the platform's IAM permission catalog supports a custom role containing only:

- `firebaseauth.users.get` — read the target user record.
- `firebaseauth.users.update` — update the target user's custom claims.

These permission identifiers are a proposed least-privilege target and must be checked in the Google Cloud IAM role editor/API for the actual `gbd-rebuild` project before assignment. Do not assume they are accepted or sufficient without validation.

If a custom role cannot be used, do not automatically grant broad Owner, Editor, or Firebase Authentication Admin access. Stop and review the narrowest supported predefined role and its full permission list before proceeding. Assign the role only to the dedicated service account in `gbd-rebuild`.

## GitHub approval and secret checks

Before any execution, an authorized project owner must independently confirm all of the following in GitHub and Google Cloud:

- The GitHub Environment `gbd-rebuild-admin-approval` exists.
- Required reviewers are configured and prevent self-approval where the repository plan/settings permit.
- The environment secret `GBD_REBUILD_ADMIN_SERVICE_ACCOUNT_JSON` exists, is scoped only to that environment, and belongs to the dedicated service account in `gbd-rebuild`.
- The secret is not a production credential. Never reveal or paste its value into chat, logs, issues, or commits.
- The service account has only the reviewed permissions in `gbd-rebuild`.
- The designated test UID is confirmed to be the intended isolated test account.
- The workflow file and script are reviewed at the exact commit to be executed.
- No unreviewed workflow, dependency, or script changes are present.

## Script and workflow blockers to resolve

- Firebase Authentication custom claims are replaced as a whole by `setCustomUserClaims`; there is no compare-and-swap/version precondition in this script. The read-merge-write sequence can overwrite another writer's claim changes if they occur between the read and write.
- The workflow's GitHub `concurrency` group serializes only runs in that workflow group. It does not lock Firebase Console edits, other workflows, backend services, or other Admin SDK clients.
- Therefore, the current script is safe to consider only during a controlled single-writer maintenance window: identify every process/person that can write custom claims for this test account, pause those writers, verify the pause, run the isolated operation, read back and compare claims, then restore writers. If all writers cannot be identified and paused, do not execute.
- A Firestore/distributed lock would help only if every custom-claims writer were changed to honor the same lock; adding a lock to this one script alone would not solve the race. Do not add extra database permissions or claim that the race is fixed by GitHub concurrency.
- A stronger future design would centralize all custom-claim mutations behind one controlled service that serializes writes for each UID. That requires changing every claim-writing path and testing it before replacing this one-off utility.
- Confirm that the GitHub authentication action exports `GOOGLE_APPLICATION_CREDENTIALS` for the script as expected and that the credentials resolve to `gbd-rebuild`.
- Validate the locked install with `npm ci` in a non-privileged job before any privileged workflow execution.
- Confirm the workflow environment approval is actually enforced; merely naming an environment is not proof that required reviewers are configured.

## Repository-wide custom-claims writer inventory (Stage 139)

A recursive inventory of the isolated branch's tracked JavaScript/TypeScript source files found two direct Admin SDK custom-claims writers:

1. `tools/admin-claim/set-test-admin-claim.mjs` — the newer utility referenced by `.github/workflows/gbd-test-admin-claim.yml`. It reads existing claims, merges `admin: true`, writes the full object, then verifies the target claim and preservation of previously observed keys.
2. `scripts/set-test-admin-claim.mjs` — a second, older standalone utility. It also reads the user's claims and calls `setCustomUserClaims` with a merged object, then verifies only `admin: true`. It has the same read-merge-write race and weaker post-write verification. The inspected claim workflow does not reference this older path.

No other direct occurrences of `setCustomUserClaims` or equivalent custom-claims write patterns were found in the 14 tracked JavaScript/TypeScript files returned by the recursive tree inventory. This is a source scan, not proof about external Cloud Functions, Cloud Run services, console operators, untracked files, or other repositories.

### Required containment before any claim change

- Treat both scripts as claim writers. Do not run the older `scripts/set-test-admin-claim.mjs`; it is not the workflow's selected entry point and has weaker verification.
- Before a future authorized run, search all other repositories and deployed backend services, and confirm no operator or service is changing custom claims for the designated UID during the maintenance window.
- Consider removing or clearly decommissioning the older standalone script in a separately reviewed change. It was not modified in this audit.
- The current workflow's concurrency group serializes only its own workflow runs; it does not coordinate with the older script or external writers.

## Execution gate

Do not dispatch the claim workflow until every check above is independently verified and the user explicitly authorizes the isolated test claim. A request to continue the audit or say “Next” is not authorization to grant the claim.

## Post-execution verification, only after separate authorization

- Confirm the workflow ran from `gbd-isolated-firebase-dec13`.
- Confirm its resolved project is exactly `gbd-rebuild`.
- Confirm the designated UID alone has `admin: true`.
- Confirm pre-existing claims remain intact.
- Record the workflow run and commit identifiers without recording secrets.
- Confirm no Hosting deployment or Firestore/Storage writes occurred.
