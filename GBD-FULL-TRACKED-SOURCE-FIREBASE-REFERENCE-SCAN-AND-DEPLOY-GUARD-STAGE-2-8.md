# GBD Full Tracked-Source Firebase Reference Scan and Deploy Guard — Stage 2.8

Branch: `gbd-isolated-firebase-dec13`
Scan date: 2026-12-13
Scope: all 56 tracked application/config/workflow source files with extensions `.js`, `.html`, `.json`, `.mjs`, `.cjs`, `.yml`, and `.yaml` from the branch tree. Search targets included the production Firebase project ID, production Firebase Hosting domain, prior Pages domain, known production web API key, Firebase app domains/storage domains, and Firebase `projectId` declarations.

## 1. Runtime Firebase configuration

- `firebase-config.js` is the runtime app bootstrap and targets `gbd-rebuild`.
- `.firebaserc` sets `gbd-rebuild` as default and retains the production project only as the explicit `production` alias.
- No additional runtime Firebase initialization or duplicate production Firebase web config was found in the 56-file scan beyond the shared bootstrap.
- Realtime Database rules remain deny-by-default except authenticated per-user presence and own presence settings, as defined in `database.rules.json`.

## 2. Intentional production website metadata

Production Hosting URL references remain in canonical/Open Graph metadata in these nine public pages:

- `about.html`
- `business-guide.html`
- `contact.html`
- `cookies.html`
- `help.html`
- `index.html`
- `privacy.html`
- `safety.html`
- `terms.html`

These are SEO/public identity references, not Firebase SDK configuration. They were not rewritten because the intended canonical domain has not been changed or approved. The previous `globalbusinessdirectory.pages.dev` reference was not found in this 56-file scan.

## 3. Critical deployment workflow finding and mitigation

Before this audit, `.github/workflows/firebase-hosting.yml` deployed to production project `global-business-director-7b2ee` using the production service-account secret. Its automatic push trigger was restricted to `main`, but it also exposed `workflow_dispatch`. A manually dispatched run selected from the isolated branch could therefore have attempted a production deployment.

**Mitigation committed on this isolated branch:** the `build_and_deploy` job now has the explicit condition:

```yaml
if: github.ref == 'refs/heads/main'
```

This preserves the intended main-branch live deployment while preventing the job from running when manually dispatched from `gbd-isolated-firebase-dec13` or another non-main branch.

This workflow edit has not been deployed or executed. It exists only in the isolated branch. The production branch workflow is unchanged. The production service-account secret and project ID remain in the workflow for the main-branch live deployment; do not copy or repurpose that credential for isolated testing.

## 4. Scope and limits

The scan covered all 56 tracked source/config/workflow files returned by the branch tree for the listed extensions. It did not inspect binary assets, image metadata, untracked files, GitHub Actions secrets, GitHub environment configuration, remote hosting settings, or content stored in Firebase/Cloudinary. The known production web API key is a public web-app config value, not a server credential; nevertheless, its presence in old artifacts or external deployment settings was not assessed.

## 5. Next security gates

1. Reconcile the remaining field/schema drift with source and representative documents.
2. Confirm the isolated administrator identity and configure a trusted custom claim using a secure administrative process.
3. Decide whether chat wallpaper is per-user or shared.
4. Add a dedicated admin inbox or explicit disposition for `reports` messaging-contact reports.
5. Review Cloudinary upload authorization, signed upload policy, allowed transformations, and asset ownership.
6. Only then author a complete Firestore rules draft and emulator suite. Keep `firestore.rules` out of Firebase deployment configuration until tests pass and explicit approval is obtained.

No Firebase rules, indexes, documents, users, Storage objects, production project settings, hosting deployments, or live workflows were changed or executed.
