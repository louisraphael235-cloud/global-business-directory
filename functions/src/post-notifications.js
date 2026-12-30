/** Pure policy helpers for trusted post activity notifications. */
export function newlyAddedLikeActors(beforeLikes, afterLikes) {
  const previous = new Set(Array.isArray(beforeLikes) ? beforeLikes.filter(uid => typeof uid === "string") : []);
  return [...new Set((Array.isArray(afterLikes) ? afterLikes : [])
    .filter(uid => typeof uid === "string" && uid && !previous.has(uid)))];
}

export function resolvePostNotificationRecipient(post, business = null) {
  if (!post || typeof post.authorId !== "string" || !post.authorId) return null;
  if (post.authorType !== "business") return { recipientUid: post.authorId, targetType: "post" };
  if (typeof post.businessId !== "string" || !post.businessId ||
      !business || business.ownerId !== post.authorId && typeof business.ownerId !== "string" ||
      business.status !== "approved" || typeof business.ownerId !== "string" || !business.ownerId) return null;
  return { recipientUid: business.ownerId, targetType: "business", businessId: post.businessId };
}

export function buildPostActivityNotification({
  type, actorUid, recipientUid, targetId, targetType = "post",
  actorName = "A GBD member", businessId = null, commentText = "", createdAt
}) {
  if (!["like", "comment"].includes(type) || typeof actorUid !== "string" || !actorUid ||
      typeof recipientUid !== "string" || !recipientUid || actorUid === recipientUid ||
      typeof targetId !== "string" || !targetId ||
      !["post", "business"].includes(targetType) || !createdAt ||
      (targetType === "business" && (typeof businessId !== "string" || !businessId))) return null;
  return {
    recipientUid, actorUid,
    actorName: typeof actorName === "string" && actorName.trim() ? actorName.trim().slice(0, 100) : "A GBD member",
    type, targetType, targetId,
    ...(targetType === "business" ? { businessId } : {}),
    ...(type === "comment" && typeof commentText === "string" ? { commentText: commentText.slice(0, 200) } : {}),
    createdAt, readAt: null, schemaVersion: 1
  };
}
