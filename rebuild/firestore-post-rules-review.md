# GBD production Firestore rules — review patch only

This is a review patch based on the complete production rules supplied by Larry on 19 December 2026. It is deliberately NOT named `firestore.rules` and is not connected to Firebase deployment. Do not publish this document as rules.

## 1. Increase the post photo limit from 4 to 20

In `match /posts/{postId}`, change BOTH occurrences:

```js
request.resource.data.images.size() <= 4
```

to:

```js
request.resource.data.images.size() <= 20
```

This applies to post creation and owner edits. It does not change the separate 20-image UI limit.

## 2. Permit a member to save or unsave only their own entry

Inside `match /posts/{postId}`, add this helper before the `allow update` statement:

```js
function validPostSavedByChange() {
  let oldList = resource.data.get('savedBy', []);
  let newList = request.resource.data.get('savedBy', []);
  return oldList is list
    && newList is list
    && newList.size() <= 10000
    && newList.toSet().difference(oldList.toSet()).hasOnly([request.auth.uid])
    && oldList.toSet().difference(newList.toSet()).hasOnly([request.auth.uid])
    && (
      newList.toSet().difference(oldList.toSet()).size() == 1
      || oldList.toSet().difference(newList.toSet()).size() == 1
    );
}
```

Then add this alternative inside the existing outer `allow update: if isActiveUser() && (...)` expression, alongside the existing likes and owner-edit alternatives:

```js
|| (
  request.resource.data.diff(resource.data).affectedKeys().hasOnly(['savedBy'])
  && validPostSavedByChange()
)
```

The one-item set difference means a user can add or remove only their own UID; they cannot change another member's saved state. The change is limited to the `savedBy` field.

## 3. Permit the post edit fields currently written by the website

In the owner-edit alternative, extend the allowed changed keys list from:

```js
[
  'text', 'images', 'city', 'country', 'area', 'location', 'updatedAt'
]
```

to:

```js
[
  'text', 'images', 'city', 'country', 'area', 'location',
  'updatedAt', 'edited', 'editedAt'
]
```

The current website edit handler writes `text`, `edited: true`, and `editedAt: serverTimestamp()`. Add these checks to that owner-edit alternative:

```js
&& request.resource.data.diff(resource.data).affectedKeys().hasAll(['text', 'edited', 'editedAt'])
&& request.resource.data.edited == true
&& request.resource.data.editedAt == request.time
```

Keep the existing author ownership check and text validation. The website does not currently send `updatedAt` in this edit action, so the rules should not require it for this operation.

## Review findings and limits

- This patch does not modify authentication, account controls, business permissions, messages, calls, or any other collection.
- The supplied production rules have no `savedBy` permission for posts; chat-message saving permission is separate and does not cover posts.
- PR #185 now adds a Saved Posts destination/list in `home.html`, querying posts where `savedBy` contains the signed-in member UID. This UI is prepared on the review branch and is not live. It depends on the secure `savedBy` update permission described above.
- The supplied post schema requires `area` and `location` strings. Confirm the website's exact mapping of Address to those fields before changing location rules or data.
- No live Firebase rules have been changed or published. This document is for review and test planning only.
