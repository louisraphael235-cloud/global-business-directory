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

- The script currently reads the existing claims and then writes a merged claims object. This preserves observed claims in the normal case, but a concurrent update between read and write can still be lost. Do not run until concurrency is prevented operationally or the write path is redesigned and reviewed.
- Confirm that the GitHub authentication action exports `GOOGLE_APPLICATION_CREDENTIALS` for the script as expected and that the credentials resolve to `gbd-rebuild`.
- Validate the locked install with `npm ci` in a non-privileged job before any privileged workflow execution.
- Confirm the workflow environment approval is actually enforced; merely naming an environment is not proof that required reviewers are configured.

## Execution gate

Do not dispatch the claim workflow until every check above is independently verified and the user explicitly authorizes the isolated test claim. A request to continue the audit or say “Next” is not authorization to grant the claim.

## Post-execution verification, only after separate authorization

- Confirm the workflow ran from `gbd-isolated-firebase-dec13`.
- Confirm its resolved project is exactly `gbd-rebuild`.
- Confirm the designated UID alone has `admin: true`.
- Confirm pre-existing claims remain intact.
- Record the workflow run and commit identifiers without recording secrets.
- Confirm no Hosting deployment or Firestore/Storage writes occurred.
