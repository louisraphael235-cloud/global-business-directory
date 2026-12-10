/**
 * Firestore gateway for GBD call sessions.
 * Mirrors the deployed calls and calls/{id}/signaling rules supplied for this rebuild.
 * Firestore Security Rules remain authoritative.
 */
const CALL_TYPES = new Set(["voice", "video"]);
const SIGNAL_KINDS = new Set(["offer", "answer", "ice", "upgrade-offer", "upgrade-answer"]);
const CALL_STATUSES = new Set(["ringing", "accepted", "rejected", "ended"]);

const requireUid = uid => {
  if (typeof uid !== "string" || !uid.trim()) throw new TypeError("A signed-in user ID is required.");
};
const requireId = (id, label) => {
  if (typeof id !== "string" || !id.trim()) throw new TypeError(label + " is required.");
};
const requirePayload = payload => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("A signaling payload object is required.");
  }
};

export function createCallRepository({ db, sdk }) {
  if (!db) throw new TypeError("Firestore database instance is required.");
  const required = ["collection", "doc", "query", "where", "onSnapshot", "addDoc", "setDoc", "getDoc", "updateDoc", "serverTimestamp"];
  for (const name of required) {
    if (typeof sdk?.[name] !== "function") throw new TypeError("Firebase Firestore SDK function missing: " + name);
  }

  const callRef = id => sdk.doc(db, "calls", id);
  const signalsRef = id => sdk.collection(db, "calls", id, "signaling");

  async function createCall(input, caller) {
    requireUid(caller?.uid);
    requireId(input?.conversationId, "Conversation ID");
    requireId(input?.calleeId, "Recipient ID");
    if (input.calleeId === caller.uid) throw new TypeError("You cannot call your own account.");
    if (!CALL_TYPES.has(input.callType)) throw new TypeError("Call type must be voice or video.");
    if (!Array.isArray(input.participants) || input.participants.length !== 2 ||
        !input.participants.includes(caller.uid) || !input.participants.includes(input.calleeId)) {
      throw new TypeError("Call participants must be exactly the caller and recipient.");
    }
    const payload = {
      conversationId: input.conversationId,
      callerId: caller.uid,
      calleeId: input.calleeId,
      callerName: String(input.callerName || caller.displayName || caller.email || "Member").slice(0, 100),
      calleeName: String(input.calleeName || "Member").slice(0, 100),
      participants: [caller.uid, input.calleeId],
      callType: input.callType,
      status: "ringing",
      createdAt: sdk.serverTimestamp()
    };
    return sdk.addDoc(sdk.collection(db, "calls"), payload);
  }

  function watchMemberCalls(uid, onValue, onError = () => {}) {
    requireUid(uid);
    if (typeof onValue !== "function") throw new TypeError("onValue callback is required.");
    const q = sdk.query(sdk.collection(db, "calls"), sdk.where("participants", "array-contains", uid));
    return sdk.onSnapshot(q, onValue, onError);
  }

  function watchCall(callId, onValue, onError = () => {}) {
    requireId(callId, "Call ID");
    return sdk.onSnapshot(callRef(callId), onValue, onError);
  }

  function watchSignals(callId, onValue, onError = () => {}) {
    requireId(callId, "Call ID");
    return sdk.onSnapshot(signalsRef(callId), onValue, onError);
  }

  async function getCall(callId, uid) {
    requireId(callId, "Call ID");
    requireUid(uid);
    const snapshot = await sdk.getDoc(callRef(callId));
    if (!snapshot.exists()) throw new Error("This call no longer exists.");
    const data = snapshot.data();
    if (!Array.isArray(data.participants) || !data.participants.includes(uid) || data.participants.length !== 2) {
      throw new Error("Your account is not a participant in this call.");
    }
    return { id: snapshot.id, ...data };
  }

  async function setStatus(callId, uid, status) {
    if (!["accepted", "rejected", "ended"].includes(status)) throw new TypeError("Unsupported call status.");
    const call = await getCall(callId, uid);
    if (status === "accepted" && (call.status !== "ringing" || call.calleeId !== uid)) {
      throw new Error("Only the recipient can accept a ringing call.");
    }
    if (status === "rejected" && (call.status !== "ringing" || call.calleeId !== uid)) {
      throw new Error("Only the recipient can reject a ringing call.");
    }
    if (status === "ended" && !["ringing", "accepted"].includes(call.status)) {
      throw new Error("This call has already finished.");
    }
    const patch = { status, updatedAt: sdk.serverTimestamp() };
    if (status === "accepted") patch.acceptedAt = sdk.serverTimestamp();
    await sdk.updateDoc(callRef(callId), patch);
  }

  async function upgradeToVideo(callId, uid) {
    const call = await getCall(callId, uid);
    if (call.status !== "accepted") throw new Error("Video can only be enabled during an accepted call.");
    if (call.callType === "video") return;
    await sdk.updateDoc(callRef(callId), { callType: "video", updatedAt: sdk.serverTimestamp() });
  }

  async function writeSignal(callId, sender, recipientId, kind, payload, { fixedId } = {}) {
    requireId(callId, "Call ID");
    requireUid(sender?.uid);
    requireId(recipientId, "Signal recipient ID");
    if (recipientId === sender.uid) throw new TypeError("A signal must be sent to the other call participant.");
    if (!SIGNAL_KINDS.has(kind)) throw new TypeError("Unsupported call signaling kind.");
    requirePayload(payload);
    const call = await getCall(callId, sender.uid);
    if (!call.participants.includes(recipientId)) throw new Error("Signal recipient is not in this call.");
    const data = {
      senderId: sender.uid,
      recipientId,
      kind,
      payload,
      createdAt: sdk.serverTimestamp()
    };
    if (fixedId) {
      requireId(fixedId, "Signal document ID");
      await sdk.setDoc(sdk.doc(db, "calls", callId, "signaling", fixedId), data);
      return { id: fixedId };
    }
    return sdk.addDoc(signalsRef(callId), data);
  }

  return Object.freeze({
    createCall,
    watchMemberCalls,
    watchCall,
    watchSignals,
    getCall,
    acceptCall: (id, uid) => setStatus(id, uid, "accepted"),
    rejectCall: (id, uid) => setStatus(id, uid, "rejected"),
    endCall: (id, uid) => setStatus(id, uid, "ended"),
    upgradeToVideo,
    writeSignal
  });
}
