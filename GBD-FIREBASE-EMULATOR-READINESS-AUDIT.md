# GBD Firebase Emulator Readiness Audit

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Scope: read-only inspection of Firebase CLI configuration and Firestore deployment wiring.

## Files inspected
- `firebase.json`
- `.firebaserc`
- `package.json`
- `firestore.rules`
- `firestore.indexes.json`

## Findings

1. `firebase.json` currently configures only Realtime Database rules through `database.rules.json`. It does not contain a Firestore rules or Firestore indexes configuration.
2. No repository file named `firestore.rules` was found on this branch.
3. No repository file named `firestore.indexes.json` was found on this branch.
4. No root `package.json` was found, so this repository snapshot does not provide a project-local Firebase CLI or test-script setup through npm.
5. `.firebaserc` sets the default Firebase project to `global-business-director-7b2ee`, the live GBD project. This makes an unqualified Firebase CLI command risky because it may target production.

## Safety decision

Do not run `firebase deploy`, do not run an unqualified Firebase CLI command, and do not create or apply Firestore rules yet.

The next testing setup should be isolated from the live project. Preferred safeguards:
- Create a separate Firebase test project, or use an explicitly isolated emulator configuration that cannot contact production services.
- Use an explicit test project alias and verify the selected project before every CLI operation.
- Add Firestore emulator configuration and a dedicated test rules file only after the intended data model and access matrix have been reviewed.
- Keep test fixtures synthetic; do not copy real user records, messages, photos, tokens, or secrets.
- Test authentication, account status, profiles, feed writes, likes, comments, messaging, and call signaling with separate user identities and expected allow/deny outcomes.
- Run rules tests before considering any production rules deployment.

## Status

This is a static configuration audit only. No Firebase CLI commands were run. No emulator was started. No project, rules, indexes, data, hosting configuration, or production resource was changed.

## Blocking prerequisite

A safe emulator/test project must be selected and configured before automated Firebase rules tests can be run. The current default project alias points to production, so it must never be treated as a test target.
