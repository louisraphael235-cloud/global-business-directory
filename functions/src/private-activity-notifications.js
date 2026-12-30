/** Pure builders for private message and call activity notifications. */
export function buildMessageNotification({actorUid,recipientUid,conversationId,actorName="",createdAt}) {
  if (typeof actorUid !== "string" || !actorUid || typeof recipientUid !== "string" || !recipientUid ||
      actorUid === recipientUid || typeof conversationId !== "string" || !conversationId ||
      conversationId.includes("/") || !createdAt) return null;
  return {
    recipientUid, actorUid,
    actorName: typeof actorName === "string" && actorName.trim() ? actorName.trim().slice(0,100) : "A GBD member",
    type: "message", targetType: "conversation", targetId: conversationId,
    createdAt, readAt: null, schemaVersion: 1
  };
}

export function buildCallNotification({type,actorUid,recipientUid,callId,conversationId,actorName="",callType="voice",createdAt}) {
  if (!["call","missed_call","call_declined"].includes(type) ||
      typeof actorUid !== "string" || !actorUid || typeof recipientUid !== "string" || !recipientUid ||
      actorUid === recipientUid || typeof callId !== "string" || !callId || callId.includes("/") ||
      typeof conversationId !== "string" || !conversationId || !["voice","video"].includes(callType) || !createdAt) return null;
  return {
    recipientUid, actorUid,
    actorName: typeof actorName === "string" && actorName.trim() ? actorName.trim().slice(0,100) : "A GBD member",
    type, targetType: "conversation", targetId: conversationId, callId, callType,
    createdAt, readAt: null, schemaVersion: 1
  };
}
