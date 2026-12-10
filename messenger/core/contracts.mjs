/**
 * Client-side mirror of the currently deployed GBD messaging contract.
 * This is validation, not a replacement for Firestore Security Rules.
 * Keep this file aligned with the rules supplied for the Messenger rebuild.
 */

const MESSAGE_KEYS = new Set([
  "senderId", "senderName", "text", "createdAt", "mediaType", "mediaUrl",
  "durationSeconds", "replyTo", "forwarded", "forwardedFrom"
]);

const REPLY_KEYS = new Set(["id", "senderId", "senderName", "text", "mediaType"]);
const CLOUDINARY_MEDIA_URL = /^https:\/\/res\.cloudinary\.com\/xx3luuyj\/.+$/;

export function validateMessagePayload(payload, { currentUid } = {}) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, errors: ["Message payload must be an object."] };
  }

  for (const key of Object.keys(payload)) {
    if (!MESSAGE_KEYS.has(key)) errors.push(`Unsupported message field: ${key}`);
  }
  if (typeof payload.senderId !== "string" || !payload.senderId) errors.push("senderId is required.");
  if (currentUid && payload.senderId !== currentUid) errors.push("senderId must match the signed-in user.");
  if (typeof payload.senderName !== "string" || payload.senderName.length > 100) errors.push("senderName must be a string of at most 100 characters.");
  if (typeof payload.text !== "string" || payload.text.length > 2000) errors.push("text must be a string of at most 2,000 characters.");
  if (!("createdAt" in payload)) errors.push("createdAt is required.");

  const hasMediaType = Object.hasOwn(payload, "mediaType");
  const hasMediaUrl = Object.hasOwn(payload, "mediaUrl");
  const hasDuration = Object.hasOwn(payload, "durationSeconds");
  const isForward = payload.forwarded === true;

  if (Object.hasOwn(payload, "replyTo")) {
    const reply = payload.replyTo;
    if (!reply || typeof reply !== "object" || Array.isArray(reply)) {
      errors.push("replyTo must be an object.");
    } else {
      for (const key of Object.keys(reply)) if (!REPLY_KEYS.has(key)) errors.push(`Unsupported replyTo field: ${key}`);
      if (typeof reply.id !== "string" || typeof reply.senderId !== "string" ||
          typeof reply.senderName !== "string" || typeof reply.text !== "string") {
        errors.push("replyTo must contain id, senderId, senderName, and text strings.");
      }
      if (reply.mediaType != null && !["image", "audio"].includes(reply.mediaType)) {
        errors.push("replyTo.mediaType must be image, audio, or null.");
      }
    }
  }

  if (isForward) {
    if (typeof payload.forwardedFrom !== "string" || payload.forwardedFrom.length > 100) {
      errors.push("forwardedFrom must be a string of at most 100 characters.");
    }
  } else if (Object.hasOwn(payload, "forwarded") && payload.forwarded !== false) {
    errors.push("forwarded must be true when supplied.");
  }

  if (typeof payload.text === "string" && payload.text.length === 0) {
    if (!["image", "audio"].includes(payload.mediaType)) {
      errors.push("An empty text message must contain supported image or audio media.");
    }
  }

  if (hasMediaType || hasMediaUrl || hasDuration) {
    if (isForward && payload.mediaType === null && payload.mediaUrl === "" && !hasDuration) {
      // The existing rules permit text-only forwarded messages to carry these null/empty fields.
    } else {
      if (!["image", "audio"].includes(payload.mediaType)) errors.push("Only image and audio attachments are currently permitted.");
      if (typeof payload.mediaUrl !== "string" || !CLOUDINARY_MEDIA_URL.test(payload.mediaUrl)) {
        errors.push("Media URL must use the existing approved Cloudinary path.");
      }
      if (payload.mediaType === "image" && hasDuration) errors.push("Image messages cannot include durationSeconds.");
      if (payload.mediaType === "audio" &&
          (typeof payload.durationSeconds !== "number" || payload.durationSeconds < 1 || payload.durationSeconds > 300)) {
        errors.push("Audio duration must be between 1 and 300 seconds.");
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function validateTwoPartyConversation(data, currentUid) {
  const participants = data?.participants;
  return Array.isArray(participants) &&
    participants.length === 2 &&
    participants.includes(currentUid) &&
    typeof data.customerId === "string" &&
    typeof data.ownerId === "string" &&
    participants.includes(data.customerId) &&
    participants.includes(data.ownerId);
}

export function validateCallCreate(data, currentUid) {
  const participants = data?.participants;
  const errors = [];
  if (data?.callerId !== currentUid) errors.push("callerId must match the signed-in user.");
  if (typeof data?.calleeId !== "string" || data.calleeId === currentUid) errors.push("calleeId must be another member.");
  if (!Array.isArray(participants) || participants.length !== 2 ||
      !participants.includes(currentUid) || !participants.includes(data?.calleeId)) {
    errors.push("A call must have exactly two participants: caller and callee.");
  }
  if (!["voice", "video"].includes(data?.callType)) errors.push("callType must be voice or video.");
  if (data?.status !== "ringing") errors.push("A new call must start in ringing state.");
  if (typeof data?.conversationId !== "string" || !data.conversationId) errors.push("conversationId is required.");
  return { valid: errors.length === 0, errors };
}

export const MESSENGER_CAPABILITIES = Object.freeze({
  text: true,
  image: true,
  audio: true,
  reply: true,
  forward: true,
  edit: true,
  deleteForEveryone: true,
  deliveryReceipts: true,
  readReceipts: true,
  saveMessage: true,
  videoAttachments: false,
  fileAttachments: false,
  reactions: false,
  deleteForMe: false
});
