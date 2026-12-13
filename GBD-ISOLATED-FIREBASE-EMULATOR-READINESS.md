# GBD Isolated Firebase Emulator Environment Readiness

Date: 2026-12-13
Branch: `gbd-global-social-rebuild-dec13`
Scope: Read-only readiness assessment and safe setup recommendation. No Firebase project, emulator, rules, index, hosting, or production resource was changed.

## Verified repository state

- `.firebaserc` maps the `default` alias to the live project `global-business-director-7b2ee`.
- `firebase.json` currently configures Realtime Database rules and Hosting only. It does not configure Firestore rules or emulator ports.
- `database.rules.json` contains Realtime Database rules for presence and presenceSettings. It is not a Firestore rules file.
- No root `package.json`, `firestore.rules`, or `firestore.indexes.json` exists on this branch.
- The web app's Firebase configuration and Auth/Firestore initialization still need a dedicated test-only path before the app can be exercised against emulators.

## Safest target

Use Firebase Local Emulator Suite with a demo project ID such as `demo-gbd-isolated`.

Firebase's official documentation explains that demo projects have no live Firebase resources; requests for products without a running emulator fail instead of falling through to live services. Firebase recommends demo projects wherever possible for stronger isolation.

The project ID must match everywhere in the test session:
- Firebase CLI command: explicitly pass `--project demo-gbd-isolated`.
- Web app test configuration: initialize Firebase with project ID `demo-gbd-isolated`.
- Auth and Firestore emulator clients: connect only to local emulator endpoints.
- Rules unit-test setup: use the same demo project ID.

Do not use the current `.firebaserc` default alias for emulator commands. Do not use `global-business-director-7b2ee` as the emulator project ID.

## Required setup sequence (not yet performed)

1. Create a test-only configuration on this branch; preserve production Firebase configuration unchanged.
2. Add an explicit Firestore rules path and emulator configuration only after a complete, reviewed `firestore.rules` file exists.
3. Add test-only Firebase initialization that selects `demo-gbd-isolated` and connects Auth and Firestore to their local emulators before any Auth/Firestore operation.
4. Add the Firebase Emulator Suite and Rules Unit Testing dependencies in a project manifest, after selecting a supported development runtime.
5. Create synthetic test users and fixtures only; never import real member data.
6. Run positive and negative security tests, including unauthenticated access, owner access, other-user access, admin boundaries, profile writes, feed/posts, likes/comments, messaging participant boundaries, and disabled-account handling.
7. Record actual test output and failures. Do not call a static review a passing runtime test.

## Runtime prerequisites and compatibility

Current Firebase CLI documentation requires Node.js 18 or later. The Emulator Suite installation guide lists Java JDK 11 or later, while the current Firestore emulator connection documentation warns that Java 21 or later will be required in an upcoming update. Before installation, check the actual machine's Node.js, npm, and Java versions against the current official Firebase documentation.

If the available computer is Windows 7, do not assume the current Node.js/Firebase CLI toolchain is supported there. Use a supported computer or hosted CI environment instead; do not weaken the runtime requirement or run unsupported binaries.

## Safety gates

- No `firebase deploy`, `firebase use`, `firebase projects:list`, or other Firebase CLI command has been run as part of this audit.
- No emulator has been started.
- No Firebase project has been created or modified.
- No live Firestore or Realtime Database data has been read or written.
- No Hosting deployment or production change has occurred.
- Do not add permissive placeholder rules. Firebase documents that if emulator rules paths are not configured, Firestore/Realtime Database/Storage emulators may run with open data security.
- Do not connect a real project to only some emulators: any non-emulated product could still contact live resources.

## Official references

- Firebase Local Emulator Suite installation and configuration: https://firebase.google.com/docs/emulator-suite/install_and_configure
- Connect to the Cloud Firestore emulator: https://firebase.google.com/docs/emulator-suite/connect_firestore
- Connect to the Authentication emulator: https://firebase.google.com/docs/emulator-suite/connect_auth
- Firebase CLI requirements: https://firebase.google.com/docs/cli

## Current decision

The safe architecture is clear: an emulator-only demo project with a test-only app configuration. The repository is not ready to start emulators or execute rules tests because Firestore rules, emulator wiring, a test app configuration, test dependencies, and a supported runtime have not yet been established. The next implementation step should be a separate, reviewable test harness on this branch, not a production Firebase change.
