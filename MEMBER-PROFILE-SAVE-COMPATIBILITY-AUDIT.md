# Member profile save compatibility audit

**Branch:** `review/education-autocomplete-only`  
**File inspected:** `member.html`  
**Safety:** Static source inspection only. No app code, rules, production data, or deployment was changed.

## Confirmed profile editor behavior

The current profile editor's `saveAll()` builds two nested objects:

- `registrationDetails`: date of birth, gender, residential address, schools, university, profession, professional qualification, country, city, company, position, hometown, website, relationship status, religion, hobbies, interests, languages, life events, and custom details.
- `profileVisibility`: visibility values for those fields, using `public`, `friends`, or `private`.

It then calls the shared `save()` function with `displayName`, `bio`, `registrationDetails`, and `profileVisibility`.

After saving, it reads the private `users/{uid}` document again and only displays success after confirming that document exists. Username changes are attempted separately; if that separate operation fails, the UI can report that profile details saved but username needs attention.

## Confirmed compatibility risks

1. The editor's details schema is broader than the registration form's schema. It includes fields such as gender, company, position, hometown, website, relationship status, religion, hobbies, interests, languages, life events, and custom details. These fields need explicit compatibility checks against the authoritative live rules.
2. Privacy values use `public`, `friends`, and `private`. The live rules and public-profile projection must agree on these exact values.
3. The editor permits `friends` visibility, but the earlier source audit found no `friendsProfiles/{uid}` rule match in the summarized live rules version. If the app writes to that collection, the write may be denied by default-deny rules.
4. The profile save is a multi-document operation. The existing client audit records a batch that writes `users/{uid}`, `publicProfiles/{uid}`, and `friendsProfiles/{uid}`. A denial of any one write rejects the atomic batch, so the UI's save can fail even if the private user payload is valid.
5. The public projection includes privacy-filtered details and `photos`; the summarized live public-profile allowlist did not include all of those fields. This must be checked against the exact live source, not assumed.
6. A successful read-back of `users/{uid}` proves only that the private document exists; the editor should also verify the intended saved values and any required public/friends projections before showing full success.
7. The UI currently treats username update as a separate follow-up operation. A profile can therefore save while the username operation fails; the warning behavior is intentional but should be tested and clearly displayed.

## Next safe test matrix

Once the verbatim live rules are available, test the exact save payloads in the Firestore emulator:

- basic name and bio only;
- country and city with Public, Friends, and Only me visibility;
- school and profession fields with each supported visibility;
- private date of birth and residential address;
- gender and other extended details;
- empty values and field deletion;
- custom details at zero, one, and maximum supported count;
- a user with an existing public profile containing legacy fields;
- a save where the private-user write is permitted but one projection write is denied;
- username unchanged, new available username, and username collision.

## Checkpoint

- Registration write-path audit: complete.
- Member profile editor payload audit: complete.
- Exact allow/deny verdict: blocked pending the exact live rules text.
- Client changes: not made pending authoritative schema.
- Production: untouched.
