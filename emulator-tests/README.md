# GBD Firestore Emulator Tests

This directory is an isolated test harness. Its Firebase project ID is
`demo-gbd-emulator`; the Firestore emulator binds to localhost port 8080.
It is not configured to deploy Hosting, Realtime Database, Functions, or
production Firestore rules.

## Important safety boundary

- `firestore.rules.review-only` must contain the exact production rules supplied
  for review, copied without edits.
- Never run `firebase deploy` from this directory.
- Tests run only through `firebase emulators:exec --project demo-gbd-emulator`.
- Passing tests validate only this local rules copy and test scenarios. They do
  not prove the live Michael James account data or production network works.

## Run

```sh
npm install
npm run test:rules
```

The suite must cover conversation creation, message create/read, paired inbox
preview + unread-count updates, participant isolation, disabled accounts, and
the call status transitions allowed by the supplied rules. In particular,
`cancelled` and `failed` are expected to be denied by the current call rules.
