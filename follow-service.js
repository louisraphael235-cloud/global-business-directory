import {
  doc,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

/*
 * Private GBD follow relationships.
 *
 * A follow is stored twice in one atomic batch:
 *   users/{followerId}/following/{targetType}_{targetId}
 *   users/{targetId}/followers/{followerId}              (user target)
 *   businesses/{targetId}/followers/{followerId}         (business target)
 *
 * Public counts must come from a trusted server-maintained aggregate.
 * Do not increment public counts from this browser module.
 */

function requireIds(followerId, targetId) {
  if (typeof followerId !== "string" || !followerId.trim()) {
    throw new Error("A signed-in follower is required.");
  }
  if (typeof targetId !== "string" || !targetId.trim()) {
    throw new Error("A valid follow target is required.");
  }
  if (followerId === targetId) {
    throw new Error("You cannot follow your own account.");
  }
}

function relationshipRefs(db, followerId, targetId, targetType) {
  const relationshipId = targetType + "_" + targetId;
  return {
    followingRef: doc(db, "users", followerId, "following", relationshipId),
    followersRef: targetType === "user"
      ? doc(db, "users", targetId, "followers", followerId)
      : doc(db, "businesses", targetId, "followers", followerId)
  };
}

export async function followUser(db, followerId, targetId) {
  requireIds(followerId, targetId);
  const refs = relationshipRefs(db, followerId, targetId, "user");
  const batch = writeBatch(db);
  const relationship = {
    followerId,
    targetId,
    targetType: "user",
    createdAt: serverTimestamp()
  };
  batch.set(refs.followingRef, relationship);
  batch.set(refs.followersRef, relationship);
  await batch.commit();
}

export async function unfollowUser(db, followerId, targetId) {
  requireIds(followerId, targetId);
  const refs = relationshipRefs(db, followerId, targetId, "user");
  const batch = writeBatch(db);
  batch.delete(refs.followingRef);
  batch.delete(refs.followersRef);
  await batch.commit();
}

export async function followBusiness(db, followerId, businessId) {
  requireIds(followerId, businessId);
  const refs = relationshipRefs(db, followerId, businessId, "business");
  const batch = writeBatch(db);
  const relationship = {
    followerId,
    targetId: businessId,
    targetType: "business",
    createdAt: serverTimestamp()
  };
  batch.set(refs.followingRef, relationship);
  batch.set(refs.followersRef, relationship);
  await batch.commit();
}

export async function unfollowBusiness(db, followerId, businessId) {
  requireIds(followerId, businessId);
  const refs = relationshipRefs(db, followerId, businessId, "business");
  const batch = writeBatch(db);
  batch.delete(refs.followingRef);
  batch.delete(refs.followersRef);
  await batch.commit();
}

export async function isFollowingUser(db, followerId, targetId) {
  requireIds(followerId, targetId);
  const { followingRef } = relationshipRefs(db, followerId, targetId, "user");
  const { getDoc } = await import("https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js");
  return (await getDoc(followingRef)).exists();
}

export async function isFollowingBusiness(db, followerId, businessId) {
  requireIds(followerId, businessId);
  const { followingRef } = relationshipRefs(db, followerId, businessId, "business");
  const { getDoc } = await import("https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js");
  return (await getDoc(followingRef)).exists();
}
