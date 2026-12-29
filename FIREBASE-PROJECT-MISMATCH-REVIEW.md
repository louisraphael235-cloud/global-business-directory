# Firebase Project Mismatch — Review Branch

## Status
Review-only configuration audit. No Firebase command was run, no Firebase project was contacted, and no deployment or data migration was performed.

## Confirmed repository configuration

- `.firebaserc` default project is `global-business-director-7b2ee`.
- `firebase.json` configures Hosting and Realtime Database rules; it does not map Firestore rules.
- `index.html` public canonical URLs and its Firebase client configuration point to `global-business-director-7b2ee`.
- `admin/review.html` initializes Firebase directly with project ID `global-business-director-7b2ee`.
- `firebase.review.json` previously pointed to `firestore.rules.review`, a filename that does not match the reviewed rules file. This review-only config has now been corrected to `firestore.rules.review-v2`.

## Candidate rebuild project

The project details supplied during the GBD rebuild work identify `gbd-rebuild` (project number `976762338288`, Firestore region `nam5`) as the newer rebuild project. The repository itself does not prove that this is the intended target for all review-branch testing or Hosting previews. Treat it as a candidate only until the owner confirms the intended target and which Firebase app credentials should be used.

## Why the project must not be switched automatically

Changing `.firebaserc`, browser Firebase configuration, Admin configuration, or deployment commands can redirect authentication, Firestore reads/writes, Storage uploads, Hosting and Admin operations to a different project. The old project may still serve the live site. A project ID change alone is not a safe migration.

## Required decision before integration

Confirm explicitly:
1. Use `gbd-rebuild` as the non-production Firebase target for this review branch.
2. Confirm the Web App configuration in that project is the one to use for client-side preview.
3. Confirm whether the review branch should use only a separate Hosting preview or also a separate Firestore/Storage/Auth test environment.

Until then:
- Keep `.firebaserc` unchanged.
- Keep existing production-facing browser Firebase configurations unchanged.
- Do not deploy Firestore rules, Hosting, Functions, or Storage rules.
- Do not connect real identity documents, payment records, or applicant data.
- Use Emulator tests or a confirmed non-production project only after the target is explicitly confirmed.

## Safe review config check

The review Firestore config now points to the existing review rules file:

```json
{
  "firestore": {
    "rules": "firestore.rules.review-v2"
  }
}
```

This file reference correction does not select a Firebase project and does not deploy anything.
