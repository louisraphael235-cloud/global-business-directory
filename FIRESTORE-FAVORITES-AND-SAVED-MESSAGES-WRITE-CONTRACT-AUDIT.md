# Firestore Favorites and Saved-Message Write Contract Audit

**Source branch:** `rebuild/gbd-clean-start`  
**Review branch:** `review/education-autocomplete-only`  
**Scope:** Static source inspection of the exact save/remove handlers. No application code, Firestore rules, or production configuration changed.

## Confirmed favorites writes

### 1. Saved member photos

- **Collection:** `favorites`
- **Create:** `addDoc(collection(db, "favorites"), ...)`
- **Payload:** `userId: me.uid`, `type: "photo"`, `photoUrl: url`, `ownerId: targetId`, `createdAt: serverTimestamp()`.
- **Duplicate check:** Client queries favorites where `userId == me.uid`, then checks existing docs for matching `type == "photo"` and `photoUrl == url`.
- **Remove:** Deletes `favorites/{favoriteDocId}` after loading saved photos.

**Rule requirements:** Create must bind userId to auth.uid; type must be an allowed value; photoUrl must be a valid allowed HTTPS media URL; ownerId must be a valid member UID; createdAt must be server timestamp. Delete must be restricted to the owner of the favorite. Client-side duplicate detection is not a security guarantee and concurrent taps can create duplicates.

### 2. Saved community posts

The saved community posts panel reads the same `favorites` collection, filters `type == "communityPost"`, displays a stored snapshot and deletes the favorite document when removed.

**Creation handler located in `community.html`.** It uses deterministic ID `favorites/{user.uid}_community_{postId}` and writes `{userId, type: "communityPost", postId, ownerId, authorName, title, text, imageUrl, originalCreatedAt, createdAt: serverTimestamp()}`. Unsave deletes that exact favorite document. Rules should bind the document ID to auth.uid and postId, verify the referenced `communityPosts/{postId}` exists and is published, and validate snapshot fields against the source record (or preferably avoid trusting client snapshots and read the original post at display time).

### 3. Saved feed posts

- **Collection:** `posts`
- **Write:** Updates `posts/{postId}` using `savedBy: arrayUnion(auth.uid)` or `arrayRemove(auth.uid)`.
- **Read:** Saved posts are queried with `savedBy array-contains auth.uid`.

**Rule requirements:** Permit only the signed-in member's own membership change in savedBy; preserve all other array entries and every unrelated post field. An update to savedBy must not become a way to change authorId, post text, media, likes, or moderation fields.

## Confirmed saved-message writes

- **Collection:** `conversations/{conversationId}/messages/{messageId}`
- **Write:** Updates `savedBy` using `arrayUnion(me.uid)` or `arrayRemove(me.uid)`.
- **Read:** For each conversation already loaded into the inbox, the client queries nested messages where `savedBy array-contains me.uid`.
- **Remove:** Uses the same arrayRemove update; there is no separate saved-message document.
- **Other message metadata:** The save handler changes only `savedBy`; it does not rewrite sender, message content, media, or createdAt.

**Rule requirements:** Caller must be a participant in the parent conversation; only their own UID may be added/removed; sender/content/media/createdAt/deletion metadata must remain unchanged. A nonparticipant must not be able to read saved messages through a direct nested collection query.

## Important limitations and design observations

1. **Client duplicate checks are race-prone.** The saved-photo handler queries then creates a random-ID document. Two simultaneous requests can both pass the duplicate check. Consider deterministic favorite document IDs or a transaction if uniqueness is required.
2. **Favorites are a mixed-type collection.** Rules must validate each allowed type separately and reject unknown types or unexpected fields. Do not permit a user to create an arbitrary type with arbitrary data.
3. **Delete ownership must be checked against stored userId.** A client-supplied userId on create is not sufficient; delete authorization must compare the existing document's owner to auth.uid.
4. **Saved-post and saved-message arrays are shared parent-document fields.** Rules must use affected-key checks and compare old/new arrays to ensure the caller can only alter their own membership.
5. **Saved-message read access is inherited from conversation membership.** Saved status does not grant access to a message or conversation to anyone else.
6. **Saved community-post create payload remains unresolved.** The read and delete path is confirmed, but the exact creation fields are not yet documented.

## Required emulator cases

- Authenticated member can create a `photo` favorite with userId equal to auth.uid and valid required fields.
- Member cannot create a favorite for another user, spoof ownerId fields, set arbitrary types, or include privileged extra fields.
- Member can delete own favorite; cannot delete another member's favorite.
- Duplicate photo favorites are detected by UI, but test/document the race condition; rules alone cannot reliably enforce uniqueness across random IDs without a trusted deterministic/transactional design.
- Member can add/remove only their own UID from a post's savedBy array.
- Member cannot alter another UID in savedBy or unrelated post fields in the same update.
- Member can add/remove only their own UID from a message's savedBy array when they are a conversation participant.
- Nonparticipant cannot read messages, even if they know the message ID or query savedBy.
- Member cannot alter message senderId, text, media, createdAt, or deletedForEveryone while saving a message.
- Resolve and test the exact `communityPost` favorite creation payload when its handler is located.

## Verdict

Saved member-photo favorites and saved-message writes are now confirmed from their actual client handlers. Saved feed posts are confirmed as parent-document array updates. Saved community-post reads/deletes are confirmed, but the create handler is still an explicit gap. This is not a production-rules pass/fail result; exact deployed rules are still required for isolated emulator validation.


## Additional cross-system finding: online presence is not Firestore

`settings.html` imports `setOnlineStatusPreference` from `presence.js`. That helper writes Firebase Realtime Database path `presenceSettings/{uid}` with `{showOnlineStatus: boolean}`. Live connections are written beneath `presence/{uid}/connections/{connectionId}`. These paths require a separate Realtime Database rules audit and are not included in Firestore collection coverage.
