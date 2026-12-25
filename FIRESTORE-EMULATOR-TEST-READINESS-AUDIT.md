# Firestore emulator test readiness audit

**Status:** Review-only audit. No tests were executed in this pass. No Firebase rules or production services were changed.

## Files inspected

- `tests/firestore-registration.test.mjs`
- `tests/firestore-profile-details.test.mjs`
- `firebase.emulator.json`
- `package.json`
- `firestore.rules.candidate` (previously confirmed not to be the exact live production rules)

## Findings

### 1. The current emulator configuration is not a live-rules test

`firebase.emulator.json` points to `firestore.rules.candidate`. That file is not the complete ruleset copied from the live production console. A passing result against it cannot establish production compatibility.

### 2. Registration test payload does not match the candidate schema

The registration test currently places fields such as `dateOfBirth`, `primarySchool`, `secondarySchool`, `university`, and `residentialAddress` at the top level of the user document. The candidate rules' registration validator reads these values from a nested `registrationDetails` map and restricts the top-level keys. This makes the test fixture internally inconsistent with the candidate rules.

The test also puts `dateOfBirth` and `residentialAddress` visibility keys in `profileVisibility`, while the candidate validator does not allow those keys. The test suite therefore needs a schema correction before its expected success cases are meaningful.

### 3. Several tests assert the intended policy, but not the current client transaction

The registration suite checks individual document writes and selected friends/public profile access. It does not yet exercise the actual atomic three-document profile save (private user + public projection + friends projection), the actual registration transaction, or the actual auth-provider payload variants.

### 4. The profile-details suite is candidate-specific

It tests nested `registrationDetails` and `profileVisibility` fields and friends-profile access. Those expectations are not proof that the live rules accept the current client, and they should not be silently treated as a production baseline.

### 5. Test commands need explicit names and separation

The current `test:registration`, `test:core`, and `test:profile` scripts all use the same `firebase.emulator.json` rules path. The project should distinguish clearly between:
- legacy candidate tests,
- the new live-baseline-derived review rules tests, and
- production (which must never be targeted by these emulator scripts).

## Required next implementation

1. Obtain and preserve the exact complete live rules text as a read-only baseline file.
2. Derive a separate review rules file from that baseline, preserving all unrelated match blocks.
3. Correct test fixtures to use the chosen canonical schema: private nested details, explicit visibility map, public projection, and (only if retained) friends projection.
4. Add tests that execute the real atomic profile-save write shape and the actual registration transaction shape.
5. Add separate cases for email, Google, and phone registration payloads.
6. Run the emulator against the exact review rules file and record the actual command output.
7. Keep the production Firebase project out of emulator/deploy commands.

## Current conclusion

The existing tests provide useful policy ideas, but they are not currently reliable evidence for the live production rules. At least the registration fixture conflicts with the candidate schema. Do not use a green result from the existing candidate suite as a release gate until the fixtures and rules source are corrected.
