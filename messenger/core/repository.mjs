/**
 * Firestore repository for GBD Messenger.
 *
 * This module deliberately accepts the Firebase SDK functions as dependencies.
 * It can therefore be tested without browser globals and can be adopted by the
 * existing messages page incrementally.
 *
 * Security note: Firestore Rules remain authoritative. Client validation here
 * improves error messages but is not a security boundary.
 */
import { validateMessagePayload, validateTwoPartyConversation } from "./contracts.mjs";

const assertUid = uid => {
  if (typeof uid !== "string" || !uid.trim()) throw new TypeError("A signed-in user ID is required.");
};

const assertConversationId = id => {
  if (typeof id !== "string" || !id.trim()) throw new TypeError("A conversation ID is required.");
};

const participantFor = (conversation, uid) =>
  (Array.isArray(conversation?.participants) ? conversation.participants : []).find(id => id !== uid) || null;

export function createMessengerRepository({ db, sdk }) {
  if (!db) throw new TypeError("Firestore database instance is required.");
  const required = [
    "collection", "doc", "query", "where", "orderBy", "onSnapshot",
    "addDoc", "getDoc", "updateDoc", "serverTimestamp", "arrayUnion",
    "arrayRemove", "increment"
  ];
  for (const key of required) {
    if (typeof sdk?.[key] !== "function") throw new TypeError(`Firebase Firestore SDK function missing: ${key}`);
  }

  const conversationRef = id => sdk.doc(db, "conversations", id);
  const messagesRef = id => sdk.collection(db, "conversations", id, "messages");

  function watchConversations(uid, onValue, onError = () => {}) {
    assertUid(uid);
    if (typeof onValue !== "function") throw new TypeError("onValue callback is required.");
    const q = sdk.query(
      sdk.collection(db, "conversations"),
      sdk.where("participants", "array-contains", uid)
    );
    return sdk.onSnapshot(q, snapshot => {
      const rows = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      onValue(rows);
    }, onError);
  }

  function watchMessages(conversationId, onValue, onError = () => {}) {
    assertConversationId(conversationId);
    if (typeof onValue !== "function") throw new TypeError("onValue callback is required.");
    const q = sdk.query(messagesRef(conversationId), sdk.orderBy("createdAt", "asc"));
    return sdk.onSnapshot(q, snapshot => {
      const docs = snapshot.docs.map(item => {
        const data = item.data();
        return { id: item.id, data: () => data };
      });
      const changes = snapshot.docChanges().map(change => {
        const data = change.doc.data();
        return { type: change.type, doc: { id: change.doc.id, data: () => data } };
      });
      // A small, read-only snapshot view lets the existing renderer migrate
      // without depending directly on Firestore SDK snapshot objects.
      onValue({
        docs,
        size: docs.length,
        forEach: callback => docs.forEach(callback),
        docChanges: () => changes
      });
    }, onError);
  }

  async function getConversation(conversationId, uid) {
    assertConversationId(conversationId);
    assertUid(uid);
    const snapshot = await sdk.getDoc(conversationRef(conversationId));
    if (!snapshot.exists()) throw new Error("This conversation no longer exists.");
    const data = snapshot.data();
    if (!validateTwoPartyConversation(data, uid)) {
      throw new Error("Your account is not a participant in this conversation.");
    }
    return { id: snapshot.id, ...data };
  }

  async function updatePreview(conversationId, uid, message, { unread = true } = {}) {
    assertConversationId(conversationId);
    assertUid(uid);
    const recipient = participantFor(message.conversation, uid);
    const preview = String(message.preview ?? "").slice(0, 2000);
    const patch = {
      lastMessage: preview,
      lastMessageAt: sdk.serverTimestamp()
    };
    if (unread && recipient) patch[`unreadCounts.${recipient}`] = sdk.increment(1);
    await sdk.updateDoc(conversationRef(conversationId), patch);
  }

  async function sendMessage(conversationId, sender, input, { preview, incrementUnread = true } = {}) {
    assertConversationId(conversationId);
    assertUid(sender?.uid);
    const conversation = await getConversation(conversationId, sender.uid);
    const payload = {
      senderId: sender.uid,
      senderName: String(sender.displayName || sender.email || "Member").slice(0, 100),
      text: String(input?.text ?? ""),
      ...(input?.mediaType ? { mediaType: input.mediaType, mediaUrl: input.mediaUrl } : {}),
      ...(input?.mediaType === "audio" ? { durationSeconds: input.durationSeconds } : {}),
      ...(input?.replyTo ? { replyTo: input.replyTo } : {}),
      ...(input?.forwarded === true ? { forwarded: true, forwardedFrom: input.forwardedFrom } : {}),
      createdAt: sdk.serverTimestamp()
    };
    const validation = validateMessagePayload(payload, { currentUid: sender.uid });
    if (!validation.valid) throw new Error(validation.errors.join(" "));
    const ref = await sdk.addDoc(messagesRef(conversationId), payload);
    const label = preview ?? (payload.mediaType === "image" ? "📷 Photo" : payload.mediaType === "audio" ? "🎙 Voice message" : payload.text);
    let previewUpdated = true;
    let warning = null;
    try {
      await updatePreview(conversationId, sender.uid, { conversation, preview: label }, { unread: incrementUnread });
    } catch (error) {
      // Do not make the UI retry a message that Firestore has already saved.
      previewUpdated = false;
      warning = "Message sent, but the conversation preview did not update: " + (error?.message || "Unknown Firestore error");
    }
    return { id: ref.id, ...payload, previewUpdated, warning };
  }

  async function markConversationRead(conversationId, uid) {
    assertConversationId(conversationId);
    assertUid(uid);
    await getConversation(conversationId, uid);
    await sdk.updateDoc(conversationRef(conversationId), { [`unreadCounts.${uid}`]: 0 });
  }

  async function updateConversationPreview(conversationId, uid, preview) {
    assertConversationId(conversationId);
    assertUid(uid);
    await getConversation(conversationId, uid);
    const text = String(preview ?? "").slice(0, 2000);
    await sdk.updateDoc(conversationRef(conversationId), {
      lastMessage: text,
      lastMessageAt: sdk.serverTimestamp()
    });
  }

  async function saveChatWallpaper(conversationId, uid, value) {
    assertConversationId(conversationId);
    assertUid(uid);
    if (typeof value !== "string" || value.length > 2048) {
      throw new TypeError("Wallpaper must be a valid string of 2,048 characters or fewer.");
    }
    await getConversation(conversationId, uid);
    await sdk.updateDoc(conversationRef(conversationId), {
      chatWallpaper: value,
      wallpaperUpdatedAt: sdk.serverTimestamp()
    });
  }

  async function changeParticipantFlag(conversationId, uid, field, enabled) {
    assertConversationId(conversationId);
    assertUid(uid);
    const allowed = new Set(["typingUsers", "archivedBy", "mutedBy", "pinnedBy"]);
    if (!allowed.has(field)) throw new TypeError("Unsupported conversation preference.");
    await sdk.updateDoc(conversationRef(conversationId), {
      [field]: enabled ? sdk.arrayUnion(uid) : sdk.arrayRemove(uid)
    });
  }

  const assertMessageId = messageId => {
    if (typeof messageId !== "string" || !messageId.trim()) throw new TypeError("Message ID is required.");
  };

  async function editMessage(conversationId, messageId, text) {
    assertConversationId(conversationId);
    assertMessageId(messageId);
    if (typeof text !== "string" || text.length > 2000) throw new TypeError("Message text must be 2,000 characters or fewer.");
    await sdk.updateDoc(sdk.doc(db, "conversations", conversationId, "messages", messageId), {
      text, edited: true, editedAt: sdk.serverTimestamp()
    });
  }

  async function deleteMessageForEveryone(conversationId, messageId, uid) {
    assertConversationId(conversationId);
    assertUid(uid);
    assertMessageId(messageId);
    await sdk.updateDoc(sdk.doc(db, "conversations", conversationId, "messages", messageId), {
      text: "",
      mediaUrl: "",
      mediaType: null,
      deletedForEveryone: true,
      deletedBy: uid,
      deletedAt: sdk.serverTimestamp()
    });
  }

  async function toggleSavedMessage(conversationId, messageId, uid, saved) {
    assertConversationId(conversationId);
    assertUid(uid);
    assertMessageId(messageId);
    await sdk.updateDoc(sdk.doc(db, "conversations", conversationId, "messages", messageId), {
      savedBy: saved ? sdk.arrayUnion(uid) : sdk.arrayRemove(uid)
    });
  }

  async function markMessageDelivered(conversationId, messageId, uid) {
    assertConversationId(conversationId);
    assertUid(uid);
    assertMessageId(messageId);
    await sdk.updateDoc(sdk.doc(db, "conversations", conversationId, "messages", messageId), {
      deliveredTo: sdk.arrayUnion(uid)
    });
  }

  async function markMessageRead(conversationId, messageId, uid) {
    assertConversationId(conversationId);
    assertUid(uid);
    assertMessageId(messageId);
    await sdk.updateDoc(sdk.doc(db, "conversations", conversationId, "messages", messageId), {
      readBy: sdk.arrayUnion(uid)
    });
  }

  return Object.freeze({
    watchConversations,
    watchMessages,
    getConversation,
    sendMessage,
    markConversationRead,
    updateConversationPreview,
    saveChatWallpaper,
    changeParticipantFlag,
    editMessage,
    deleteMessageForEveryone,
    toggleSavedMessage,
    markMessageDelivered,
    markMessageRead
  });
}
