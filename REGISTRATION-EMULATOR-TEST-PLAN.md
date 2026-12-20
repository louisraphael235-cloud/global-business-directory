# GBD registration and profile-privacy emulator test plan

Status: review-only test specification. No live Firebase rules or production data are changed.

## Scope

Validate the two-step registration flow and its Firestore privacy boundary before wiring it into the live app. Use the Firebase Emulator Suite with a disposable test project and synthetic users only.

## Required fixtures

- Admin user matching the configured admin UID.
- New email/password user.
- New Google-authenticated user.
- New phone-authenticated user.
- Existing legacy user with no registration fields.
- Two ordinary users who mutually follow each other.
- Two ordinary users where only one follows the other.

## Rules and data tests

| ID | Scenario | Expected |
|---|---|---|
| R-01 | New user creates own user document with all required registration fields, valid visibility map and registrationCompleted=true | Allow |
| R-21 | New Auth account creates its private profile with registrationCompleted=false and no registration maps | Allow |
| R-22 | Incomplete account changes registrationCompleted from false to true with both valid maps | Allow |
| R-23 | Incomplete account marks registrationCompleted=true without both valid maps | Deny |
| R-24 | Completed account attempts to reset registrationCompleted to false | Deny |
| R-25 | Legacy user document with no registrationCompleted field remains readable and usable | Allow |
| R-02 | User attempts to create another user's private document | Deny |
| R-03 | Registration map contains an unexpected key | Deny |
| R-04 | Date of birth is malformed or not a string | Deny |
| R-05 | Full DOB visibility is set to public or friends | Deny |
| R-06 | Residential address visibility is set to public or friends | Deny |
| R-07 | Country/city/school/profession visibility uses public/private/friends | Allow |
| R-08 | Visibility contains an unsupported value | Deny |
| R-09 | User attempts to change uid, email, role or createdAt | Deny |
| R-10 | User writes full DOB or residential address into publicProfiles | Deny |
| R-11 | User writes DOB or residential address into friendsProfiles | Deny |
| R-12 | Unauthenticated visitor reads users/{uid} | Deny |
| R-13 | Active member reads publicProfiles | Allow, but only public projection fields exist |
| R-14 | Non-mutual follower reads friendsProfiles | Deny |
| R-15 | Mutual followers read friendsProfiles | Allow, only friends-marked fields exist |
| R-16 | User reads own private user document | Allow |
| R-17 | Existing legacy account reads and uses its existing profile without registration fields | Allow |
| R-18 | Existing legacy account is not forced to complete new registration | Allow |
| R-19 | Unapproved/inactive account accesses private profile | Deny |
| R-20 | Non-admin attempts to write another user's friends projection | Deny |

## Authentication and navigation tests

| ID | Scenario | Expected |
|---|---|---|
| A-01 | New email registration completes both steps | Account record created with registrationCompleted=true |
| A-02 | New email registration leaves Step 2 incomplete | Cannot enter Home; no completed profile is written |
| A-03 | Email verification is still required before normal sign-in | Remains enforced |
| A-04 | New Google user signs in | Routed to onboarding before Home |
| A-05 | New phone user verifies SMS | Routed to onboarding before Home |
| A-06 | Existing email user signs in | Goes to Home as before |
| A-07 | Existing Google/phone user signs in | Goes to Home as before |
| A-08 | New user opens /home.html directly | Guard redirects to onboarding |
| A-09 | User refreshes during onboarding | Remains in onboarding; no private draft persisted in browser storage |
| A-10 | User signs out during onboarding | Private account retains registrationCompleted=false and resumes onboarding on next sign-in |
| A-13 | Existing legacy member signs in with no registrationCompleted field | Continues to Home without forced onboarding |
| A-11 | Completed new user refreshes Home | Remains signed in and can enter Home |
| A-12 | Disabled account attempts onboarding or Home | Denied by account-control check |

## Projection and visibility tests

1. Public projection contains only fields whose visibility is public.
2. Friends projection contains only fields whose visibility is friends.
3. Private fields remain only in users/{uid}.
4. Changing visibility from public to private removes the old public projection value in the same batch.
5. Changing visibility from friends to private removes the old friends projection value in the same batch.
6. A failed batch leaves projections unchanged; no partial exposure is accepted.
7. Full DOB and residential address never appear in public/friends projection, even if a malicious client submits them.

## Implementation constraints

- Do not use production credentials or real personal data in emulator tests.
- Keep the currently deployed Firestore rules untouched until the complete candidate compiles and all relevant tests pass.
- The existing repository file rebuild/firestore.rules is a separate minimal ruleset. It is not the complete live rules pasted by the owner and must not replace them.
- Do not add a Firestore rules deploy target to firebase.json as part of this test-plan step.
- Existing account, business, post, messaging, call, signaling, and admin rules must be regression-tested unchanged in the complete candidate.


## Emulator harness

The review branch now has a dedicated `firebase.emulator.json`, an isolated npm test command, and a Node test harness. It points only to `firestore.rules.candidate`; it does not alter `firebase.json`, the deployed project, Hosting, or live rules. The candidate file must be created from the complete owner-supplied production rules before the suite can run. The tests intentionally fail fast with a clear message while that candidate is absent.

Run after the candidate and dependencies are ready:

```bash
npm install
npm run test:registration
```


## Transactional client-write compatibility tests

These cases cover the current `account.html` transaction contract in addition to the field-validation matrix above:

| ID | Scenario | Expected |
|---|---|---|
| T-01 | New registration creates pending `users/{uid}`, safe `publicProfiles/{uid}`, and owned `usernames/{handle}` in one transaction | Allow atomically |
| T-02 | Step 2 changes pending user to completed and writes both registration maps while preserving the same username | Allow atomically |
| T-03 | Username is already reserved by another UID | Candidate handle skipped; never overwrite the other owner's reservation |
| T-04 | No candidate username is available | Transaction fails; no partial user/public profile write |
| T-05 | Public profile contains only the safe fields written by the client; legacy sensitive fields are removed where present | Allow cleanup; deny new sensitive values |
| T-06 | A failure in any one of the three document writes | No partial transaction commit |
| T-07 | Existing public profile already has a username | Reuse it; do not create a second username reservation |
| T-08 | New registration's public profile contains no DOB, residential address, school, profession, city, or country values | Allow |

