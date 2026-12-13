# GBD Firebase security and deployment wiring audit

**Branch:** `gbd-global-social-rebuild-dec13`  
**Status:** source inspection only. No configuration changes made.

## Confirmed repository configuration

### Realtime Database
- `firebase.json` configures the Realtime Database rules file as `database.rules.json`.
- `database.rules.json` denies root reads/writes and separately allows authenticated users to read/write their own `presence/{uid}` and `presenceSettings/{uid}` records.
- These rules protect Realtime Database paths used by presence. They do not protect Firestore collections.

### Firestore
- The inspected `firebase.json` has no `firestore.rules` or `firestore.indexes` configuration.
- The repository tree does not currently contain a dedicated `firestore.rules` or `firestore.indexes.json` file.
- The supplied Firestore rules discussed in the current work are not wired into this repository's Firebase CLI deployment configuration.
- As a result, simply editing `database.rules.json` would not fix Firestore permission errors.

## Required future configuration (not applied)

Before any Firebase release, the reviewed Firestore rules file must be explicitly configured under the `firestore` section of `firebase.json`, and any required composite indexes must be version-controlled. The exact file and index definitions must be validated against the final app queries and emulator tests.

Do not add a Firestore rules file to deployment configuration until:
1. the complete canonical schema and permission matrix are approved;
2. rules are implemented on the isolated branch;
3. Firestore Emulator tests pass for allowed and denied cases;
4. the final configuration diff is reviewed;
5. the owner explicitly approves the production release.

## Release safety

- Keep Realtime Database presence rules and Firestore rules as distinct artifacts.
- Do not overwrite presence rules while correcting Firestore permissions.
- Do not publish rules from this review branch to the live Firebase project.
- Do not treat a successful Hosting deploy as proof that Firestore rules were deployed.
- Verify the actual Firebase Console rules after any separately approved release.
