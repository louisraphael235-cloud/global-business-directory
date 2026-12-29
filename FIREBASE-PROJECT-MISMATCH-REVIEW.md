# Firebase Project Mismatch — Review Branch

## Status

The owner has confirmed that `gbd-rebuild` is the non-production Firebase project for GBD review and testing. This is a review-branch configuration change only. No Firebase service was contacted, no command was run against Firebase, and no deployment or data migration was performed.

## Confirmed repository configuration

- The `.firebaserc` default remains `global-business-director-7b2ee` to preserve the existing production/default target.
- A separate `.firebaserc` alias named `review` now points to `gbd-rebuild`.
- `firebase.json` configures Hosting and Realtime Database rules; it does not map Firestore rules.
- `firebase.review.json` maps Firestore rules to `firestore.rules.review-v2`.
- `index.html`, `auth-guard.js`, `account.html`, and `admin/review.html` were inspected and contain Firebase configuration for `global-business-director-7b2ee`.
- The public canonical URLs and structured website URLs in `index.html` also point to the older Hosting domain.

## Important separation

The review alias does not change the default project. Future review-only Firebase CLI operations must explicitly select the review alias, for example:

```sh
firebase --project review --config firebase.review.json use
```

For a deployment command, the explicit project and config must also be supplied, and deployment must remain separately gated by owner approval. No deployment is authorized by this audit.

## Remaining client configuration blocker

The repository contains duplicated browser Firebase configurations. The project ID alone is not enough to safely initialize the new client app. The actual Web App configuration for the Web App registered under `gbd-rebuild` is still required (apiKey, authDomain, storageBucket, messagingSenderId, appId, and any enabled measurement settings). Do not copy or reuse the old project's values.

Before changing any browser page, inspect every Firebase initialization site and move review-only pages to a shared review config while leaving production pages and canonical URLs unchanged. Authentication, Firestore and Storage must be checked separately in the rebuild project. No live credentials or secrets should be committed.

## Safe review config

`firebase.review.json` currently contains only the reviewed Firestore rules mapping:

```json
{
  "firestore": {
    "rules": "firestore.rules.review-v2"
  }
}
```

This config does not deploy Hosting, Storage rules, Functions, or Realtime Database rules. No Firebase CLI command or Firebase service connection was run as part of this change.
