import { canonicalPair, isPairBlocked } from "./block-policy.js";
import { reconcilePresencePair } from "./presence-reconciliation.js";

async function revokePresencePair(realtime, pair) {
  await realtime.ref().update({
    [`presenceAccess/${pair.memberA}/${pair.memberB}`]: null,
    [`presenceAccess/${pair.memberB}/${pair.memberA}`]: null
  });
}

async function assertCurrentFriendshipEligible(firestore, pair) {
  const [memberASnap, memberBSnap, controlASnap, controlBSnap, friendshipSnap] = await Promise.all([
    firestore.doc(`users/${pair.memberA}`).get(),
    firestore.doc(`users/${pair.memberB}`).get(),
    firestore.doc(`accountControls/${pair.memberA}`).get(),
    firestore.doc(`accountControls/${pair.memberB}`).get(),
    firestore.doc(`friendships/${pair.pairId}`).get()
  ]);
  if (!memberASnap.exists || !memberBSnap.exists) return "friend-account-unavailable";
  if ((controlASnap.exists && controlASnap.get("status") !== "active") ||
      (controlBSnap.exists && controlBSnap.get("status") !== "active")) return "friend-account-inactive";
  if (isPairBlocked(pair.memberA, memberASnap.get("blockedUsers"), pair.memberB, memberBSnap.get("blockedUsers"))) {
    return "friend-request-blocked";
  }
  if (!friendshipSnap.exists || friendshipSnap.get("status") !== "active") return "friendship-no-longer-active";
  return null;
}

/**
 * Trusted friendship lifecycle primitives.
 * Firestore friendships are authoritative; RTDB grants are derived and are
 * written only after acceptance commits. Acceptance retries repair missing grants.
 */
export async function acceptFriendRequest({
  firestore, realtime, requestId, actorUid, serverTimestamp
}) {
  if (!firestore || !realtime || typeof requestId !== "string" || !requestId ||
      requestId.includes("/") || requestId.length > 128 ||
      typeof actorUid !== "string" || !actorUid || typeof serverTimestamp !== "function") {
    throw new TypeError("firestore, realtime, valid requestId, actorUid and serverTimestamp are required");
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

  // Derive directional grants from the current friendship, block/account state,
  // and each member's live showOnlineStatus preference. The reconciler revalidates
  // after writing, so acceptance cannot blindly override a privacy opt-out.
  const presence = await reconcilePresencePair({
    firestore,
    realtime,
    leftUid: acceptedPair.memberA,
    rightUid: acceptedPair.memberB
  });
  if (!presence.eligible) {
    const invalidReason = await assertCurrentFriendshipEligible(firestore, acceptedPair);
    throw new Error(invalidReason || "friendship-no-longer-active");
  }

  return {
    success: true,
    pairId: acceptedPair.pairId,
    grantsSynchronized: true,
    viewerAToB: presence.viewerAToB,
    viewerBToA: presence.viewerBToA
  };
}

/**
 * Validate membership before touching derived grants. Then revoke grants before
 * deleting the authoritative friendship, so partial failure causes denial.
 */
export async function unfriend({ firestore, realtime, actorUid, targetUid }) {
  if (!firestore || !realtime || typeof actorUid !== "string" ||
      typeof targetUid !== "string" || !actorUid || !targetUid ||
      actorUid.length > 128 || targetUid.length > 128 || actorUid === targetUid) {
    throw new TypeError("firestore, realtime and two distinct valid user IDs are required");
  }

  const pair = canonicalPair(actorUid, targetUid);
  const friendshipRef = firestore.doc(`friendships/${pair.pairId}`);
  const validateMembership = async transaction => {
    const snap = await transaction.get(friendshipRef);
    if (!snap.exists) throw new Error("friendship-not-found");
    const friendship = snap.data();
    if (friendship.status !== "active" ||
        ![friendship.memberA, friendship.memberB].includes(actorUid) ||
        ![friendship.memberA, friendship.memberB].includes(targetUid)) {
      throw new Error("friendship-not-authorized");
    }
  };

  await firestore.runTransaction(validateMembership);
  await realtime.ref().update({
    [`presenceAccess/${actorUid}/${targetUid}`]: null,
    [`presenceAccess/${targetUid}/${actorUid}`]: null
  });
  await firestore.runTransaction(async transaction => {
    await validateMembership(transaction);
    transaction.delete(friendshipRef);
  });
  // Catch a concurrent retry that re-granted immediately before deletion.
  await revokePresencePair(realtime, pair);

  return { success: true, pairId: pair.pairId, grantsRevoked: true };
}
