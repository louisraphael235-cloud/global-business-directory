rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() { return request.auth != null; }
    function owner(uid) { return signedIn() && request.auth.uid == uid; }
    function admin() { return signedIn() && request.auth.token.admin == true; }
    function activeMember() {
      return signedIn() &&
        (!exists(/databases/$(database)/documents/accountControls/$(request.auth.uid)) ||
         get(/databases/$(database)/documents/accountControls/$(request.auth.uid)).data.status == "active");
    }
    match /users/{uid} {
      allow read: if owner(uid) || admin();
      allow create: if activeMember() && owner(uid) &&
        request.resource.data.keys().hasOnly(["uid","displayName","email","createdAt","lastSeen","status","showOnlineStatus","photoURL","country","bio"]) &&
        request.resource.data.uid == uid &&
        request.resource.data.status == "active";
      allow update: if activeMember() && owner(uid) &&
        request.resource.data.uid == resource.data.uid &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(["displayName","photoURL","country","bio","showOnlineStatus","lastSeen"]);
      allow delete: if false;
    }
    match /publicProfiles/{uid} {
      allow read: if activeMember();
      allow create: if activeMember() && owner(uid) && request.resource.data.uid == uid &&
        request.resource.data.keys().hasOnly(["uid","displayName","photoURL","country","bio","createdAt","updatedAt"]);
      allow update: if activeMember() && owner(uid) && request.resource.data.uid == resource.data.uid &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(["displayName","photoURL","country","bio","updatedAt"]);
      allow delete: if false;
    }
    match /follows/{followId} {
      allow read: if activeMember() &&
        (resource.data.followerId == request.auth.uid || resource.data.followingId == request.auth.uid);
      allow create: if activeMember() &&
        request.resource.data.keys().hasOnly(["followerId","followingId","createdAt"]) &&
        request.resource.data.followerId == request.auth.uid &&
        request.resource.data.followingId is string &&
        request.resource.data.followingId != request.auth.uid &&
        followId == request.auth.uid + "__" + request.resource.data.followingId;
      allow update: if false;
      allow delete: if activeMember() && resource.data.followerId == request.auth.uid;
    }
    match /posts/{postId} {
      allow read: if activeMember() && resource.data.visibility == "public";
      allow create: if activeMember() &&
        request.resource.data.authorId == request.auth.uid &&
        request.resource.data.keys().hasOnly(["authorId","authorName","body","createdAt","visibility","photoUrls"]) &&
        request.resource.data.body is string &&
        request.resource.data.body.size() > 0 &&
        request.resource.data.body.size() <= 2000 &&
        request.resource.data.visibility == "public" &&
        (!("photoUrls" in request.resource.data) ||
          (request.resource.data.photoUrls is list &&
           request.resource.data.photoUrls.size() <= 4 &&
           (request.resource.data.photoUrls.size() == 0 || (request.resource.data.photoUrls[0] is string && request.resource.data.photoUrls[0].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
           (request.resource.data.photoUrls.size() <= 1 || (request.resource.data.photoUrls[1] is string && request.resource.data.photoUrls[1].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
           (request.resource.data.photoUrls.size() <= 2 || (request.resource.data.photoUrls[2] is string && request.resource.data.photoUrls[2].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
           (request.resource.data.photoUrls.size() <= 3 || (request.resource.data.photoUrls[3] is string && request.resource.data.photoUrls[3].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+')))));
      allow update: if activeMember() && resource.data.authorId == request.auth.uid &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(["body"]) &&
        request.resource.data.body is string && request.resource.data.body.size() <= 2000;
      allow delete: if activeMember() && (resource.data.authorId == request.auth.uid || admin());
    }
    match /businesses/{businessId} {
      allow read: if activeMember() && (resource.data.status == "approved" || resource.data.ownerId == request.auth.uid || admin());
      allow create: if activeMember() &&
        request.resource.data.ownerId == request.auth.uid &&
        request.resource.data.status == "pending" &&
        request.resource.data.keys().hasOnly(["ownerId","name","category","country","description","status","createdAt","photoUrls"]) &&
        request.resource.data.name is string && request.resource.data.name.size() > 1 &&
        request.resource.data.name.size() <= 100 &&
        (!("photoUrls" in request.resource.data) ||
          (request.resource.data.photoUrls is list &&
           request.resource.data.photoUrls.size() <= 10 &&
          (request.resource.data.photoUrls.size() <= 0 || (request.resource.data.photoUrls[0] is string && request.resource.data.photoUrls[0].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 1 || (request.resource.data.photoUrls[1] is string && request.resource.data.photoUrls[1].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 2 || (request.resource.data.photoUrls[2] is string && request.resource.data.photoUrls[2].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 3 || (request.resource.data.photoUrls[3] is string && request.resource.data.photoUrls[3].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 4 || (request.resource.data.photoUrls[4] is string && request.resource.data.photoUrls[4].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 5 || (request.resource.data.photoUrls[5] is string && request.resource.data.photoUrls[5].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 6 || (request.resource.data.photoUrls[6] is string && request.resource.data.photoUrls[6].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 7 || (request.resource.data.photoUrls[7] is string && request.resource.data.photoUrls[7].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 8 || (request.resource.data.photoUrls[8] is string && request.resource.data.photoUrls[8].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+'))) &&
          (request.resource.data.photoUrls.size() <= 9 || (request.resource.data.photoUrls[9] is string && request.resource.data.photoUrls[9].matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+')))));
      allow update: if (activeMember() && resource.data.ownerId == request.auth.uid &&
        request.resource.data.ownerId == resource.data.ownerId &&
        request.resource.data.status == resource.data.status &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(["name","category","country","description"])) ||
        (admin() &&
         request.resource.data.ownerId == resource.data.ownerId &&
         request.resource.data.diff(resource.data).affectedKeys().hasOnly(["status","verified","reviewedAt","reviewedBy","verificationUpdatedAt","verificationUpdatedBy"]) &&
         request.resource.data.status in ["pending","approved","rejected"] &&
         (!("reviewedBy" in request.resource.data) || request.resource.data.reviewedBy == request.auth.uid) &&
         (!("reviewedAt" in request.resource.data) || request.resource.data.reviewedAt == request.time) &&
         (!("verified" in request.resource.data) || request.resource.data.verified is bool) &&
         (!("verificationUpdatedBy" in request.resource.data) || request.resource.data.verificationUpdatedBy == request.auth.uid) &&
         (!("verificationUpdatedAt" in request.resource.data) || request.resource.data.verificationUpdatedAt == request.time));
      allow delete: if admin();
    }
    match /businessReviews/{reviewId} {
      allow read: if activeMember();
      allow create: if activeMember() &&
        request.resource.data.keys().hasOnly(["businessId","authorId","rating","text","createdAt"]) &&
        request.resource.data.authorId == request.auth.uid &&
        request.resource.data.businessId is string &&
        exists(/databases/$(database)/documents/businesses/$(request.resource.data.businessId)) &&
        get(/databases/$(database)/documents/businesses/$(request.resource.data.businessId)).data.status == "approved" &&
        request.resource.data.rating is int &&
        request.resource.data.rating >= 1 && request.resource.data.rating <= 5 &&
        request.resource.data.text is string && request.resource.data.text.size() <= 1000;
      allow update, delete: if activeMember() && resource.data.authorId == request.auth.uid;
    }
    match /conversations/{conversationId} {
      function isParticipant() {
        return signedIn() && request.auth.uid in resource.data.participants;
      }
      allow read: if activeMember() && isParticipant();
      allow create: if activeMember() &&
        request.resource.data.keys().hasOnly(["participants","createdAt","updatedAt","lastMessage","lastMessageAt"]) &&
        request.resource.data.participants is list &&
        request.resource.data.participants.size() == 2 &&
        request.auth.uid in request.resource.data.participants &&
        request.resource.data.participants[0] != request.resource.data.participants[1];
      allow update: if activeMember() && isParticipant() &&
        request.resource.data.participants == resource.data.participants &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(["updatedAt","lastMessage","lastMessageAt"]);
      allow delete: if false;

      match /typing/{uid} {
        function conversationParticipants() {
          return get(/databases/$(database)/documents/conversations/$(conversationId)).data.participants;
        }
        allow read: if activeMember() && request.auth.uid in conversationParticipants();
        allow create, update: if activeMember() &&
          request.auth.uid == uid &&
          request.auth.uid in conversationParticipants() &&
          request.resource.data.keys().hasOnly(["typing","updatedAt"]) &&
          request.resource.data.typing is bool;
        allow delete: if activeMember() &&
          request.auth.uid == uid &&
          request.auth.uid in conversationParticipants();
      }

      match /messages/{messageId} {
        function parentConversation() {
          return get(/databases/$(database)/documents/conversations/$(conversationId)).data;
        }
        function canUseConversation() {
          return activeMember() &&
            request.auth.uid in parentConversation().participants;
        }
        allow read: if canUseConversation();
        allow create: if canUseConversation() &&
          request.resource.data.senderId == request.auth.uid &&
          (
            (request.resource.data.type == "text" &&
             request.resource.data.keys().hasOnly(["senderId","text","type","createdAt"]) &&
             request.resource.data.text is string &&
             request.resource.data.text.size() > 0 &&
             request.resource.data.text.size() <= 5000) ||
            (request.resource.data.type == "image" &&
             request.resource.data.keys().hasOnly(["senderId","type","mediaUrl","publicId","text","createdAt"]) &&
             request.resource.data.text is string &&
             request.resource.data.text.size() <= 160 &&
             request.resource.data.mediaUrl is string &&
             request.resource.data.mediaUrl.matches('https://res\\.cloudinary\\.com/[^/]+/image/upload/[^ ]+') &&
             request.resource.data.mediaUrl.size() <= 2048 &&
             request.resource.data.publicId is string &&
             request.resource.data.publicId.matches('gbd/users/[^/]+/[^/]+') &&
             request.resource.data.publicId.size() <= 256) ||
            (request.resource.data.type == "audio" &&
             request.resource.data.keys().hasOnly(["senderId","type","mediaUrl","publicId","text","createdAt"]) &&
             request.resource.data.text == "Voice message" &&
             request.resource.data.mediaUrl is string &&
             request.resource.data.mediaUrl.matches('https://res\\.cloudinary\\.com/[^/]+/video/upload/[^ ]+') &&
             request.resource.data.mediaUrl.size() <= 2048 &&
             request.resource.data.publicId is string &&
             request.resource.data.publicId.matches('gbd/users/[^/]+/[^/]+') &&
             request.resource.data.publicId.size() <= 256)
          );
        allow update: if canUseConversation() &&
          resource.data.senderId == request.auth.uid &&
          request.resource.data.diff(resource.data).affectedKeys().hasOnly(["text"]) &&
          request.resource.data.text is string &&
          request.resource.data.text.size() > 0 &&
          request.resource.data.text.size() <= 5000;
        allow delete: if canUseConversation() && resource.data.senderId == request.auth.uid;
      }
    }
    match /accountControls/{uid} {
      allow read: if owner(uid) || admin();
      allow create, update: if admin() &&
        request.resource.data.keys().hasOnly(["status","updatedAt","updatedBy"]) &&
        request.resource.data.status in ["active","disabled"] &&
        request.resource.data.updatedBy == request.auth.uid &&
        request.resource.data.updatedAt == request.time;
      allow delete: if false;
    }
    match /notifications/{uid}/items/{notificationId} {
      function validFollowAlert() {
        return request.resource.data.type == "follow" &&
          request.resource.data.actorId == request.auth.uid &&
          request.resource.data.sourceId == request.auth.uid + "__" + uid &&
          exists(/databases/$(database)/documents/follows/$(request.resource.data.sourceId)) &&
          get(/databases/$(database)/documents/follows/$(request.resource.data.sourceId)).data.followerId == request.auth.uid &&
          get(/databases/$(database)/documents/follows/$(request.resource.data.sourceId)).data.followingId == uid;
      }
      function validMessageAlert() {
        return request.resource.data.type == "message" &&
          request.resource.data.actorId == request.auth.uid &&
          request.resource.data.sourceId is string &&
          request.resource.data.messageId is string &&
          exists(/databases/$(database)/documents/conversations/$(request.resource.data.sourceId)) &&
          request.auth.uid in get(/databases/$(database)/documents/conversations/$(request.resource.data.sourceId)).data.participants &&
          uid in get(/databases/$(database)/documents/conversations/$(request.resource.data.sourceId)).data.participants &&
          exists(/databases/$(database)/documents/conversations/$(request.resource.data.sourceId)/messages/$(request.resource.data.messageId)) &&
          get(/databases/$(database)/documents/conversations/$(request.resource.data.sourceId)/messages/$(request.resource.data.messageId)).data.senderId == request.auth.uid;
      }
      function validAdminAlert() {
        return admin() && request.resource.data.type in ["business","missed_call","system"] &&
          (request.resource.data.type != "business" ||
            (request.resource.data.sourceId is string &&
             exists(/databases/$(database)/documents/businesses/$(request.resource.data.sourceId)) &&
             get(/databases/$(database)/documents/businesses/$(request.resource.data.sourceId)).data.ownerId == uid));
      }
      allow read: if activeMember() && request.auth.uid == uid;
      allow create: if activeMember() &&
        request.resource.data.keys().hasOnly(["type","title","body","createdAt","read","actorId","sourceId","messageId"]) &&
        request.resource.data.type in ["message","follow","business","missed_call","system"] &&
        request.resource.data.title is string && request.resource.data.title.size() <= 120 &&
        request.resource.data.body is string && request.resource.data.body.size() <= 500 &&
        request.resource.data.read == false &&
        (validFollowAlert() || validMessageAlert() || validAdminAlert());
      allow update: if activeMember() && request.auth.uid == uid &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly(["read","readAt"]) &&
        request.resource.data.read is bool;
      allow delete: if false;
    }
    match /{document=**} { allow read, write: if false; }
  }
}