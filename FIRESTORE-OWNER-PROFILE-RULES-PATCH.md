# Owner-supplied Firestore rules — profile patch fragment

Status: review-only patch fragment. This is NOT a complete deployable rules file. Apply these replacements to the exact owner-supplied rules only after the emulator tests pass. Keep every unrelated match block unchanged. Do not deploy from this fragment.

## 1. Add these validation helpers inside `match /databases/{database}/documents`

```javascript
function validProfileDetails(data) {
  let d = data.get('registrationDetails', {});
  return d is map
    && d.keys().hasOnly([
      'dateOfBirth','gender','residentialAddress','primarySchool',
      'secondarySchool','university','profession',
      'professionalQualification','country','city','company','position',
      'hometown','website','relationshipStatus','religion','hobbies',
      'interests','languages','lifeEvents','customDetails'
    ])
    && (!('customDetails' in d) ||
      (d.customDetails is list && d.customDetails.size() <= 20));
}

function validProfileVisibility(data) {
  let v = data.get('profileVisibility', {});
  let custom = v.get('customDetails', {});
  return v is map
    && v.keys().hasOnly([
      'age','gender','primarySchool','secondarySchool','university',
      'profession','professionalQualification','country','city','company',
      'position','hometown','website','relationshipStatus','religion',
      'hobbies','interests','languages','lifeEvents','customDetails'
    ])
    && custom is map
    && custom.size() <= 20
    && (!('age' in v) || v.age in ['public','friends','private'])
    && (!('gender' in v) || v.gender in ['public','friends','private'])
    && (!('primarySchool' in v) || v.primarySchool in ['public','friends','private'])
    && (!('secondarySchool' in v) || v.secondarySchool in ['public','friends','private'])
    && (!('university' in v) || v.university in ['public','friends','private'])
    && (!('profession' in v) || v.profession in ['public','friends','private'])
    && (!('professionalQualification' in v) || v.professionalQualification in ['public','friends','private'])
    && (!('country' in v) || v.country in ['public','friends','private'])
    && (!('city' in v) || v.city in ['public','friends','private'])
    && (!('company' in v) || v.company in ['public','friends','private'])
    && (!('position' in v) || v.position in ['public','friends','private'])
    && (!('hometown' in v) || v.hometown in ['public','friends','private'])
    && (!('website' in v) || v.website in ['public','friends','private'])
    && (!('relationshipStatus' in v) || v.relationshipStatus in ['public','friends','private'])
    && (!('religion' in v) || v.religion in ['public','friends','private'])
    && (!('hobbies' in v) || v.hobbies in ['public','friends','private'])
    && (!('interests' in v) || v.interests in ['public','friends','private'])
    && (!('languages' in v) || v.languages in ['public','friends','private'])
    && (!('lifeEvents' in v) || v.lifeEvents in ['public','friends','private']);
}

function validCloudinaryPhotoList(value, maxItems) {
  return value is list && value.size() <= maxItems;
}

function mutualUserFollows(uid) {
  return activeMember()
    && request.auth.uid != uid
    && exists(/databases/$(database)/documents/follows/$(request.auth.uid + '_user_' + uid))
    && exists(/databases/$(database)/documents/follows/$(uid + '_user_' + request.auth.uid));
}
```

Notes:
- DOB and residential address remain in the owner-only `users/{uid}.registrationDetails`; neither is accepted in a public or friends projection.
- The existing editor currently calculates age in the browser. The projection rules below allow an age value only when the owner's `profileVisibility.age` is public/friends. This is a display projection, not the full date of birth.
- Photo-list URL validation and per-field text length limits should be tightened in a follow-up test pass; the list size caps below match the current editor's 10-photo cap.

## 2. Replace only the existing `match /users/{uid}` block with this block

```javascript
match /users/{uid} {
  allow read: if owner(uid) || admin();

  allow create: if activeMember() &&
    owner(uid) &&
    request.resource.data.keys().hasOnly([
      'uid','displayName','email','createdAt','lastSeen','status',
      'showOnlineStatus','photoURL','country','bio','authMethod',
      'phoneNumber','registrationCompleted','registrationDetails',
      'profileVisibility','updatedAt'
    ]) &&
    request.resource.data.uid == uid &&
    request.resource.data.status == 'active' &&
    request.resource.data.email == request.auth.token.get('email', '') &&
    request.resource.data.createdAt == request.time &&
    request.resource.data.updatedAt == request.time &&
    (!('registrationCompleted' in request.resource.data) ||
      request.resource.data.registrationCompleted == false) &&
    (!('authMethod' in request.resource.data) ||
      request.resource.data.authMethod in ['email','phone','google']) &&
    (!('phoneNumber' in request.resource.data) ||
      (request.resource.data.phoneNumber is string &&
       request.resource.data.phoneNumber.size() <= 32)) &&
    validProfileDetails(request.resource.data) &&
    validProfileVisibility(request.resource.data);

  allow update: if activeMember() &&
    owner(uid) &&
    request.resource.data.uid == resource.data.uid &&
    request.resource.data.diff(resource.data).affectedKeys().hasOnly([
      'email','displayName','photoURL','country','bio','showOnlineStatus',
      'lastSeen','username','profilePhoto','coverPhoto','photos',
      'registrationDetails','profileVisibility','registrationCompleted',
      'authMethod','phoneNumber','updatedAt'
    ]) &&
    (request.resource.data.email == resource.data.email ||
      request.resource.data.email == request.auth.token.get('email', '')) &&
    (!request.resource.data.diff(resource.data).affectedKeys().hasAny(['bio']) ||
      (request.resource.data.bio is string && request.resource.data.bio.size() <= 500)) &&
    (!request.resource.data.diff(resource.data).affectedKeys().hasAny(['photos']) ||
      validCloudinaryPhotoList(request.resource.data.photos, 10)) &&
    (!request.resource.data.diff(resource.data).affectedKeys().hasAny(['registrationCompleted']) ||
      request.resource.data.registrationCompleted is bool) &&
    (!request.resource.data.diff(resource.data).affectedKeys().hasAny(['authMethod']) ||
      request.resource.data.authMethod in ['email','phone','google']) &&
    (!request.resource.data.diff(resource.data).affectedKeys().hasAny(['phoneNumber']) ||
      (request.resource.data.phoneNumber is string &&
       request.resource.data.phoneNumber.size() <= 32)) &&
    validProfileDetails(request.resource.data) &&
    validProfileVisibility(request.resource.data);

  allow delete: if false;
}
```

## 3. Replace only the existing `match /publicProfiles/{uid}` block

```javascript
match /publicProfiles/{uid} {
  function validPublicProfileKeys() {
    return request.resource.data.keys().hasOnly([
      'userId','uid','username','displayName','profilePhoto','photoURL',
      'coverPhoto','photos','createdAt','bio','gender','age','primarySchool','secondarySchool','university',
      'profession','professionalQualification','country','city','company',
      'position','hometown','website','relationshipStatus','religion',
      'hobbies','interests','languages','lifeEvents','customDetails','updatedAt'
    ])
    && (!('photos' in request.resource.data) ||
      validCloudinaryPhotoList(request.resource.data.photos, 10))
    && (!('customDetails' in request.resource.data) ||
      (request.resource.data.customDetails is list &&
       request.resource.data.customDetails.size() <= 20))
    && (!('bio' in request.resource.data) ||
      (request.resource.data.bio is string && request.resource.data.bio.size() <= 500));
  }

  allow read: if activeMember();

  allow create, update: if activeMember() &&
    owner(uid) &&
    request.resource.data.userId == uid &&
    (!('uid' in request.resource.data) || request.resource.data.uid == uid) &&
    validPublicProfileKeys();

  allow delete: if false;
}
```

The projection allowlist deliberately excludes `dateOfBirth`, `residentialAddress`, `address`, and legacy `school`. The client sends delete transforms for those legacy keys, so they are removed rather than retained in the public document.

## 4. Replace only the existing `match /follows/{followId}` block

```javascript
match /follows/{followId} {
  // Follow documents contain only public relationship IDs and timestamps.
  // Profile pages query public follower/following lists and counts.
  allow read: if activeMember();

  allow create: if activeMember() &&
    request.resource.data.keys().hasOnly([
      'followerId','targetId','targetType','createdAt'
    ]) &&
    request.resource.data.followerId == request.auth.uid &&
    request.resource.data.targetId is string &&
    request.resource.data.targetId.size() > 0 &&
    request.resource.data.targetId != request.auth.uid &&
    request.resource.data.targetType == 'user' &&
    request.resource.data.createdAt == request.time &&
    followId == request.auth.uid + '_user_' + request.resource.data.targetId;

  allow update: if false;

  allow delete: if activeMember() &&
    resource.data.followerId == request.auth.uid;
}
```

This follows the actual review-branch client contract in `member.html`, `member-connections.html`, and `public-member.html`: `followerId`, `targetId`, `targetType: 'user'`, and document IDs `{followerUid}_user_{targetUid}`. It is intentionally not compatible with the old `followingId` / double-underscore schema; migrate existing follow documents before deploying this change.

## 5. Add this new `friendsProfiles` match block before the final catch-all deny

```javascript
match /friendsProfiles/{uid} {
  function validFriendsProfileKeys() {
    return request.resource.data.keys().hasOnly([
      'userId','gender','age','primarySchool','secondarySchool','university',
      'profession','professionalQualification','country','city','company',
      'position','hometown','website','relationshipStatus','religion',
      'hobbies','interests','languages','lifeEvents','customDetails','updatedAt'
    ])
    && (!('customDetails' in request.resource.data) ||
      (request.resource.data.customDetails is list &&
       request.resource.data.customDetails.size() <= 20));
  }

  allow read: if mutualUserFollows(uid);

  allow create, update: if activeMember() &&
    owner(uid) &&
    request.resource.data.userId == uid &&
    validFriendsProfileKeys();

  allow delete: if false;
}
```

## 6. Add a username reservation match block

The member profile's `ensureMemberUsername()` transaction reads candidate documents in `usernames/{username}` and creates the selected reservation with `{userId, username, createdAt}`. The owner-supplied rules currently have no `usernames` match, so the final catch-all deny blocks this setup.

```javascript
match /usernames/{username} {
  allow read: if activeMember();

  allow create: if activeMember() &&
    request.resource.data.keys().hasOnly(['userId','username','createdAt']) &&
    request.resource.data.userId == request.auth.uid &&
    request.resource.data.username == username &&
    username.matches('^[a-z0-9][a-z0-9_]{2,19}
    request.resource.data.createdAt == request.time;

  allow update: if false;

  allow delete: if activeMember() &&
    resource.data.userId == request.auth.uid;
}
```

## Important verification gates before this fragment can become deployable

1. The client currently performs a single batch to write `users/{uid}`, `publicProfiles/{uid}`, and `friendsProfiles/{uid}`. The actual rules emulator must prove that batch is accepted.
2. The editor's current public/friends projection functions filter fields in JavaScript. Rules above prevent direct sensitive-key fields, but they do not independently recompute every projection value from the private document. A malicious owner can intentionally publish a value under an allowed display field; an owner can already choose to disclose their own information. If stronger server-enforced projection equality is required, add per-field `getAfter(users/{uid})` comparisons and tests before release.
3. The current public-profile read rule is preserved as `activeMember()`; it is not changed to allow logged-out visitors.
4. The follow schema changes from `followingId` / `follower__following` to the client-confirmed `targetId` / `follower_user_target`. Existing follow documents need a migration plan.
5. No rules have been deployed. This fragment is not a complete rules file and must not be pasted into Firebase as a replacement.
) &&
    request.resource.data.createdAt == request.time;

  allow update: if false;

  allow delete: if activeMember() &&
    resource.data.userId == request.auth.uid;
}
```

## Important verification gates before this fragment can become deployable

1. The client currently performs a single batch to write `users/{uid}`, `publicProfiles/{uid}`, and `friendsProfiles/{uid}`. The actual rules emulator must prove that batch is accepted.
2. The editor's current public/friends projection functions filter fields in JavaScript. Rules above prevent direct sensitive-key fields, but they do not independently recompute every projection value from the private document. A malicious owner can intentionally publish a value under an allowed display field; an owner can already choose to disclose their own information. If stronger server-enforced projection equality is required, add per-field `getAfter(users/{uid})` comparisons and tests before release.
3. The current public-profile read rule is preserved as `activeMember()`; it is not changed to allow logged-out visitors.
4. The follow schema changes from `followingId` / `follower__following` to the client-confirmed `targetId` / `follower_user_target`. Existing follow documents need a migration plan.
5. No rules have been deployed. This fragment is not a complete rules file and must not be pasted into Firebase as a replacement.
) &&
    request.resource.data.createdAt == request.time;

  allow update: if false;

  allow delete: if activeMember() &&
    resource.data.userId == request.auth.uid;
}
```

## Important verification gates before this fragment can become deployable

1. The client currently performs a single batch to write `users/{uid}`, `publicProfiles/{uid}`, and `friendsProfiles/{uid}`. The actual rules emulator must prove that batch is accepted.
2. The editor's current public/friends projection functions filter fields in JavaScript. Rules above prevent direct sensitive-key fields, but they do not independently recompute every projection value from the private document. A malicious owner can intentionally publish a value under an allowed display field; an owner can already choose to disclose their own information. If stronger server-enforced projection equality is required, add per-field `getAfter(users/{uid})` comparisons and tests before release.
3. The current public-profile read rule is preserved as `activeMember()`; it is not changed to allow logged-out visitors.
4. The follow schema changes from `followingId` / `follower__following` to the client-confirmed `targetId` / `follower_user_target`. Existing follow documents need a migration plan.
5. No rules have been deployed. This fragment is not a complete rules file and must not be pasted into Firebase as a replacement.
) &&
    request.resource.data.createdAt == request.time;

  allow update: if false;

  allow delete: if activeMember() &&
    resource.data.userId == request.auth.uid;
}
```

## Important verification gates before this fragment can become deployable

1. The client currently performs a single batch to write `users/{uid}`, `publicProfiles/{uid}`, and `friendsProfiles/{uid}`. The actual rules emulator must prove that batch is accepted.
2. The editor's current public/friends projection functions filter fields in JavaScript. Rules above prevent direct sensitive-key fields, but they do not independently recompute every projection value from the private document. A malicious owner can intentionally publish a value under an allowed display field; an owner can already choose to disclose their own information. If stronger server-enforced projection equality is required, add per-field `getAfter(users/{uid})` comparisons and tests before release.
3. The current public-profile read rule is preserved as `activeMember()`; it is not changed to allow logged-out visitors.
4. The follow schema changes from `followingId` / `follower__following` to the client-confirmed `targetId` / `follower_user_target`. Existing follow documents need a migration plan.
5. No rules have been deployed. This fragment is not a complete rules file and must not be pasted into Firebase as a replacement.
