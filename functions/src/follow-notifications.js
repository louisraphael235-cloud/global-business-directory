export function isActiveNotificationAccount(controlExists, status) {
  return !controlExists || status === "active";
}

export function isBlockedFollowPair(actorUid, actorBlockedUsers, recipientUid, recipientBlockedUsers) {
  const actorBlocks = Array.isArray(actorBlockedUsers) && actorBlockedUsers.includes(recipientUid);
  const recipientBlocks = Array.isArray(recipientBlockedUsers) && recipientBlockedUsers.includes(actorUid);
  return actorBlocks || recipientBlocks;
}

/** Build a minimal recipient-scoped notification from trusted source documents. */
export function buildFollowNotification({
  follow, followId, business = null, actorProfile = null,
  actorUid, recipientUid, recipientName = "", createdAt
}) {
  if (!follow || typeof followId !== "string" || !followId || followId.includes("/") ||
      follow.followerId !== actorUid || !actorUid || !recipientUid || actorUid === recipientUid ||
      !["user", "business"].includes(follow.targetType) ||
      typeof follow.targetId !== "string" || !follow.targetId ||
      (follow.targetType === "user" && follow.targetId !== recipientUid) ||
      (follow.targetType === "business" && (!business || business.ownerId !== recipientUid || business.status !== "approved")) ||
      !createdAt) return null;

  const actorName = typeof actorProfile?.displayName === "string" && actorProfile.displayName.trim()
    ? actorProfile.displayName.trim().slice(0, 100) : "A GBD member";
  const safeRecipientName = typeof recipientName === "string" ? recipientName.trim().slice(0, 100) : "";
  return {
    recipientUid,
    actorUid,
    actorName,
    type: "follow",
    targetType: follow.targetType,
    targetId: follow.targetId,
    ...(follow.targetType === "business" && typeof business.businessName === "string"
      ? { targetName: business.businessName.slice(0, 120) } : {}),
    ...(safeRecipientName ? { recipientName: safeRecipientName } : {}),
    createdAt,
    readAt: null,
    schemaVersion: 1
  };
}
