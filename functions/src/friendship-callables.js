import { acceptFriendRequest, unfriend } from "./friendship-lifecycle.js";

export function createAcceptFriendRequestHandler({ firestore, realtime, FieldValue, HttpsError }) {
  return async request => {
    const actorUid = request.auth?.uid;
    if (!actorUid) throw new HttpsError("unauthenticated", "Sign in to accept friend requests.");
    const requestId = request.data?.requestId;
    if (typeof requestId !== "string" || !requestId || requestId.includes("/") || requestId.length > 128) {
      throw new HttpsError("invalid-argument", "A valid friend request ID is required.");
    }
    try {
      return await acceptFriendRequest({
        firestore, realtime, requestId, actorUid,
        serverTimestamp: () => FieldValue.serverTimestamp()
      });
    } catch (error) {
      const code = error?.message;
      if (code === "friend-request-not-found") throw new HttpsError("not-found", "Friend request not found.");
      if (code === "friend-request-not-authorized") throw new HttpsError("permission-denied", "Only the recipient can accept this request.");
      if (code === "friend-request-not-pending" || code === "accepted-request-without-active-friendship") throw new HttpsError("failed-precondition", "This friend request is no longer available.");
      if (code === "friend-account-unavailable" || code === "friend-account-inactive" || code === "friend-request-blocked") throw new HttpsError("failed-precondition", "This friendship cannot be created.");
      if (error instanceof TypeError) throw new HttpsError("invalid-argument", "Invalid friend request details.");
      throw new HttpsError("internal", "Unable to accept this friend request. Please try again.");
    }
  };
}

export function createUnfriendHandler({ firestore, realtime, HttpsError }) {
  return async request => {
    const actorUid = request.auth?.uid;
    if (!actorUid) throw new HttpsError("unauthenticated", "Sign in to manage friendships.");
    const targetUid = request.data?.targetUid;
    if (typeof targetUid !== "string" || !targetUid || targetUid.length > 128 || targetUid === actorUid) {
      throw new HttpsError("invalid-argument", "A valid other member ID is required.");
    }
    try {
      return await unfriend({ firestore, realtime, actorUid, targetUid });
    } catch (error) {
      const code = error?.message;
      if (code === "friendship-not-found") throw new HttpsError("not-found", "Friendship not found.");
      if (code === "friendship-not-authorized") throw new HttpsError("permission-denied", "You are not a member of this friendship.");
      if (error instanceof TypeError) throw new HttpsError("invalid-argument", "Invalid friendship details.");
      throw new HttpsError("internal", "Unable to end this friendship. Please try again.");
    }
  };
}
