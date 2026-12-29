import { canonicalPair, isPairBlocked } from "./block-policy.js";

/**
 * Trusted friendship lifecycle primitives.
 * Firestore friendships are authoritative; RTDB grants are derived and are
 * written only after acceptance commits. Acceptance retries repair missing grants.
 */
export async function acceptFriendRequest({
  firestore, realtime, requestId, actorUid, serverTimestamp
}) {
  if (!firestore || !realtime || typeof requestId !== "string" || !requestId ||
      typeof actorUid !== "string" || !actorUid || typeof serverTimestamp !== "function") {
    throw new TypeError("firestore, realtime, requestId, actorUid and serverTimestamp are required");
  }

  const requestRef = firestore.doc(`friendRequests/${requestId}`);
  let acceptedPair;

  await firestore.runTransaction(async transaction => {
    const requestSnap = await transaction.get(requestRef);
    if (!requestSnap.exists) throw new Error("friend-request-not-found");
    const request = requestSnap.data();
    const senderUid = request.senderUid;
    const recipientUid = request.recipientUid;
    if (typeof senderUid !== "string" || typeof recipientUid !== "string" ||
        senderUid === recipientUid || actorUid !== recipientUid) {
      throw new Error("friend-request-not-authorized");
    }
    if (request.status !== "pending" && request.status !== "accepted") {
      throw new Error("friend-request-not-pending");
    }

    const pair = canonicalPair(senderUid, recipientUid);
    const friendshipRef = firestore.doc(`friendships/${pair.pairId}`);
    const senderRef = firestore.doc(`users/${senderUid}`);
    const recipientRef = firestore.doc(`users/${recipientUid}`);
    const senderControlRef = firestore.doc(`accountControls/${senderUid}`);
    const recipientControlRef = firestore.doc(`accountControls/${recipientUid}`);
    const [senderSnap, recipientSnap, senderControl, recipientControl, friendshipSnap] =
      await Promise.all([
        transaction.get(senderRef), transaction.get(recipientRef),
        transaction.get(senderControlRef), transaction.get(recipientControlRef),
        transaction.get(friendshipRef)
      ]);

    if (!senderSnap.exists || !recipientSnap.exists) throw new Error("friend-account-unavailable");
    const senderData = senderSnap.data();
    const recipientData = recipientSnap.data();
    if (isPairBlocked(senderUid, senderData.blockedUsers, recipientUid, recipientData.blockedUsers)) {
      throw new Error("friend-request-blocked");
    }
    if ((senderControl.exists && senderControl.get("status") !== "active") ||
        (recipientControl.exists && recipientControl.get("status") !== "active")) {
      throw new Error("friend-account-inactive");
    }

    if (request.status === "accepted" &&
        (!friendshipSnap.exists || friendshipSnap.get("status") !== "active")) {
      throw new Error("accepted-request-without-active-friendship");
    }

    const now = serverTimestamp();
    if (request.status === "pending") {
      transaction.set(friendshipRef, {
        memberA: pair.memberA,
        memberB: pair.memberB,
        status: "active",
        createdAt: now,
        acceptedAt: now,
        updatedAt: now,
        schemaVersion: 1
      });
      transaction.update(requestRef, {
        status: "accepted",
        acceptedAt: now,
        updatedAt: now
      });
    }
    acceptedPair = pair;
  });

  // A failure here is safe: no grant exists yet. Retrying an accepted request
  // revalidates authoritative state and repairs the two derived grants.
  await realtime.ref().update({
    [`presenceAccess/${actorUid}/${acceptedPair.memberA === actorUid ? acceptedPair.memberB : acceptedPair.memberA}`]: true,
    [`presenceAccess/${actorUid === acceptedPair.memberA ? acceptedPair.memberB : acceptedPair.memberA}/${actorUid}`]: true
  });

  return { success: true, pairId: acceptedPair.pairId, grantsSynchronized: true };
}

/**
 * Revoke derived access before removing the authoritative friendship. If the
 * Firestore transaction later fails, the result is a safe temporary denial.
 */
export async function unfriend({
  firestore, realtime, actorUid, targetUid
}) {
  if (!firestore || !realtime || typeof actorUid !== "string" ||
      typeof targetUid !== "string" || !actorUid || !targetUid || actorUid === targetUid) {
    throw new TypeError("firestore, realtime and two distinct user IDs are required");
  }
  const pair = canonicalPair(actorUid, targetUid);
  await realtime.ref().update({
    [`presenceAccess/${actorUid}/${targetUid}`]: null,
    [`presenceAccess/${targetUid}/${actorUid}`]: null
  });

  const friendshipRef = firestore.doc(`friendships/${pair.pairId}`);
  await firestore.runTransaction(async transaction => {
    const friendshipSnap = await transaction.get(friendshipRef);
    if (!friendshipSnap.exists) return;
    const friendship = friendshipSnap.data();
    if (friendship.status !== "active" ||
        ![friendship.memberA, friendship.memberB].includes(actorUid) ||
        ![friendship.memberA, friendship.memberB].includes(targetUid)) {
      throw new Error("friendship-not-authorized");
    }
    transaction.delete(friendshipRef);
  });
  return { success: true, pairId: pair.pairId, grantsRevoked: true };
}
