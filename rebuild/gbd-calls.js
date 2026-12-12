/*
 * GBD Calls — isolated calling engine
 * This file is intentionally standalone and is NOT imported by the app yet.
 * Firebase SDK functions and the authenticated user are injected by the app.
 * TURN credentials must be supplied by the trusted server/Worker, never embedded here.
 */
export function createGbdCalls({
  db, user, firestore, getIceServers, onState = () => {}, onRemoteStream = () => {},
  onLocalStream = () => {}, onIncomingCall = () => {}, onError = () => {}
}) {
  const required = ["doc","collection","addDoc","setDoc","updateDoc","getDoc","onSnapshot","serverTimestamp","query","where"];
  for (const name of required) if (typeof firestore?.[name] !== "function") throw new Error("GBD Calls: missing Firestore function " + name);
  if (!db || !user?.uid || typeof getIceServers !== "function") throw new Error("GBD Calls: database, signed-in user and secure ICE server provider are required.");

  const f = firestore;
  const state = {
    phase: "idle", callId: null, peerId: null, callType: null,
    muted: false, cameraEnabled: true, speakerEnabled: false,
    pendingUpgrade: false, isCaller: false
  };
  let pc = null, localStream = null, remoteStream = null;
  let callUnsub = null, signalUnsub = null, incomingUnsub = null;
  let seenSignals = new Set(), activeCall = null, disposed = false;

  const publish = (patch = {}) => {
    Object.assign(state, patch);
    onState({ ...state });
  };
  const fail = error => {
    onError(error instanceof Error ? error : new Error(String(error)));
  };
  const stopStream = stream => stream?.getTracks?.().forEach(track => track.stop());
  const callRef = id => f.doc(db, "calls", id);
  const signalsRef = id => f.collection(db, "calls", id, "signaling");

  async function makePeer(callId) {
    const iceServers = await getIceServers();
    if (!Array.isArray(iceServers) || !iceServers.length) throw new Error("Secure call connection servers are unavailable.");
    pc = new RTCPeerConnection({ iceServers });
    remoteStream = new MediaStream();
    pc.ontrack = event => {
      const stream = event.streams?.[0];
      if (stream) stream.getTracks().forEach(track => {
        if (!remoteStream.getTracks().some(t => t.id === track.id)) remoteStream.addTrack(track);
      });
      onRemoteStream(remoteStream);
    };
    pc.onicecandidate = async event => {
      if (!event.candidate || !state.callId) return;
      try {
        await f.addDoc(signalsRef(callId), {
          senderId: user.uid, recipientId: state.peerId, kind: "ice",
          payload: event.candidate.toJSON(), createdAt: f.serverTimestamp()
        });
      } catch (error) { fail(error); }
    };
    pc.onconnectionstatechange = () => {
      if (!pc) return;
      if (pc.connectionState === "connected") publish({ phase: "connected" });
      if (["failed","disconnected"].includes(pc.connectionState)) publish({ phase: pc.connectionState });
      if (pc.connectionState === "closed" && !disposed) publish({ phase: "ended" });
    };
    if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    return pc;
  }

  async function acquireMedia(type) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This device or browser does not support calls.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: type === "video" ? { facingMode: "user" } : false
    });
    localStream = stream;
    onLocalStream(stream);
    return stream;
  }

  async function acquireVideoTrack() {
    if (!localStream || !pc) throw new Error("The call is not ready for video.");
    if (localStream.getVideoTracks().length) return localStream.getVideoTracks()[0];
    const cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
    const track = cameraStream.getVideoTracks()[0];
    localStream.addTrack(track);
    pc.addTrack(track, localStream);
    onLocalStream(localStream);
    return track;
  }

  async function sendSignal(kind, payload = {}) {
    if (!state.callId || !state.peerId) throw new Error("There is no active call.");
    return f.addDoc(signalsRef(state.callId), {
      senderId: user.uid, recipientId: state.peerId, kind, payload,
      createdAt: f.serverTimestamp()
    });
  }

  async function handleSignal(snapshot) {
    for (const change of snapshot.docChanges()) {
      if (change.type !== "added" || seenSignals.has(change.doc.id)) continue;
      seenSignals.add(change.doc.id);
      const signal = change.doc.data();
      if (signal.recipientId !== user.uid || signal.senderId !== state.peerId || !pc) continue;
      try {
        if (signal.kind === "answer" && state.isCaller) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
          publish({ phase: "connecting" });
        } else if (signal.kind === "offer" && !state.isCaller) {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal("answer", pc.localDescription.toJSON());
          publish({ phase: "connecting" });
        } else if (signal.kind === "ice" && signal.payload) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.payload));
        } else if (signal.kind === "upgrade-offer") {
          publish({ pendingUpgrade: true, phase: "upgrade-requested" });
          onState({ ...state, upgradePrompt: { from: signal.senderId } });
        } else if (signal.kind === "upgrade-answer") {
          if (signal.payload?.accepted) {
            await acquireVideoTrack();
            await pc.setLocalDescription(await pc.createOffer());
            await sendSignal("upgrade-description", pc.localDescription.toJSON());
            publish({ callType: "video", pendingUpgrade: false, phase: "connecting" });
          } else publish({ pendingUpgrade: false, phase: "connected" });
        } else if (signal.kind === "upgrade-description") {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal("upgrade-final-answer", pc.localDescription.toJSON());
          publish({ callType: "video", pendingUpgrade: false, phase: "connecting" });
        } else if (signal.kind === "upgrade-final-answer") {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
          publish({ callType: "video", pendingUpgrade: false, phase: "connecting" });
        } else if (signal.kind === "end") {
          await cleanup("ended");
        }
      } catch (error) { fail(error); }
    }
  }

  function watchCall(callId) {
    callUnsub?.(); signalUnsub?.();
    callUnsub = f.onSnapshot(callRef(callId), snap => {
      if (!snap.exists()) return cleanup("ended");
      activeCall = snap.data();
      if (["rejected","ended","missed","cancelled"].includes(activeCall.status)) cleanup(activeCall.status);
    }, fail);
    signalUnsub = f.onSnapshot(f.query(signalsRef(callId), f.where("recipientId", "==", user.uid)), handleSignal, fail);
  }

  async function startCall({ recipientId, conversationId, type = "voice", callerName = "", calleeName = "" }) {
    if (state.phase !== "idle" && state.phase !== "ended") throw new Error("Finish the current call before starting another.");
    if (!recipientId || recipientId === user.uid || !conversationId) throw new Error("A valid conversation and recipient are required.");
    if (!["voice","video"].includes(type)) throw new Error("Unsupported call type.");
    publish({ phase: "preparing", peerId: recipientId, callType: type, isCaller: true });
    try {
      await acquireMedia(type);
      const ref = await f.addDoc(f.collection(db, "calls"), {
        conversationId, callerId: user.uid, calleeId: recipientId,
        callerName, calleeName, participants: [user.uid, recipientId],
        callType: type, status: "ringing", createdAt: f.serverTimestamp()
      });
      publish({ callId: ref.id, phase: "ringing" });
      await makePeer(ref.id);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal("offer", pc.localDescription.toJSON());
      watchCall(ref.id);
      return ref.id;
    } catch (error) { await cleanup("failed"); throw error; }
  }

  async function acceptCall(callId) {
    const snap = await f.getDoc(callRef(callId));
    if (!snap.exists()) throw new Error("This call is no longer available.");
    const call = snap.data();
    if (call.calleeId !== user.uid || call.status !== "ringing") throw new Error("This call cannot be accepted.");
    publish({ phase: "preparing", callId, peerId: call.callerId, callType: call.callType, isCaller: false });
    try {
      await acquireMedia(call.callType);
      await makePeer(callId);
      await f.updateDoc(callRef(callId), { status: "accepted", acceptedAt: f.serverTimestamp(), updatedAt: f.serverTimestamp() });
      watchCall(callId);
      publish({ phase: "connecting" });
    } catch (error) { await cleanup("failed"); throw error; }
  }

  async function rejectCall(callId) {
    await f.updateDoc(callRef(callId), { status: "rejected", updatedAt: f.serverTimestamp() });
  }

  async function requestVideoUpgrade() {
    if (state.phase !== "connected" || state.callType !== "voice" || state.pendingUpgrade) throw new Error("A video upgrade cannot be requested right now.");
    publish({ pendingUpgrade: true, phase: "upgrade-requested" });
    await sendSignal("upgrade-offer", { requestedAt: Date.now() });
  }

  async function respondToVideoUpgrade(accepted) {
    if (!state.pendingUpgrade || state.phase !== "upgrade-requested") throw new Error("There is no pending video request.");
    if (!accepted) {
      await sendSignal("upgrade-answer", { accepted: false });
      publish({ pendingUpgrade: false, phase: "connected" });
      return;
    }
    await acquireVideoTrack();
    await sendSignal("upgrade-answer", { accepted: true });
    publish({ pendingUpgrade: false, phase: "connecting" });
  }

  async function toggleMute() {
    if (!localStream) return false;
    state.muted = !state.muted;
    localStream.getAudioTracks().forEach(track => track.enabled = !state.muted);
    publish({ muted: state.muted });
    return state.muted;
  }
  async function toggleCamera() {
    if (!localStream?.getVideoTracks().length) throw new Error("Video is not active.");
    state.cameraEnabled = !state.cameraEnabled;
    localStream.getVideoTracks().forEach(track => track.enabled = state.cameraEnabled);
    publish({ cameraEnabled: state.cameraEnabled });
    return state.cameraEnabled;
  }
  async function switchCamera() {
    if (!localStream?.getVideoTracks().length) throw new Error("Video is not active.");
    const current = localStream.getVideoTracks()[0];
    const facing = current.getSettings().facingMode === "environment" ? "user" : "environment";
    const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: facing } }, audio: false });
    const replacement = next.getVideoTracks()[0];
    const sender = pc?.getSenders().find(item => item.track?.kind === "video");
    if (!sender) { stopStream(next); throw new Error("Camera sender is unavailable."); }
    await sender.replaceTrack(replacement);
    localStream.removeTrack(current); current.stop();
    localStream.addTrack(replacement); onLocalStream(localStream);
    return facing;
  }
  async function setSpeaker(enabled) {
    const audio = document.querySelectorAll("[data-gbd-remote-audio]");
    let applied = false;
    for (const element of audio) {
      if (typeof element.setSinkId === "function") {
        try { await element.setSinkId(enabled ? "default" : ""); applied = true; } catch {}
      }
    }
    publish({ speakerEnabled: !!enabled });
    return applied;
  }

  async function cleanup(finalPhase = "ended") {
    callUnsub?.(); signalUnsub?.(); callUnsub = signalUnsub = null;
    if (pc) { pc.ontrack = null; pc.onicecandidate = null; pc.close(); pc = null; }
    stopStream(localStream); localStream = null; remoteStream = null;
    onLocalStream(null); onRemoteStream(null);
    seenSignals.clear(); activeCall = null;
    publish({ phase: finalPhase, callId: null, peerId: null, callType: null, muted: false, cameraEnabled: true, pendingUpgrade: false, isCaller: false });
  }
  async function endCall() {
    if (state.callId) {
      try { await sendSignal("end"); await f.updateDoc(callRef(state.callId), { status: "ended", endedAt: f.serverTimestamp(), updatedAt: f.serverTimestamp() }); }
      finally { await cleanup("ended"); }
    } else await cleanup("ended");
  }

  function listenForIncomingCalls() {
    incomingUnsub?.();
    const q = f.query(f.collection(db, "calls"), f.where("calleeId", "==", user.uid), f.where("status", "==", "ringing"));
    incomingUnsub = f.onSnapshot(q, snapshot => {
      snapshot.docChanges().forEach(change => {
        if (change.type === "added") onIncomingCall({ id: change.doc.id, ...change.doc.data() });
      });
    }, fail);
    return incomingUnsub;
  }

  function dispose() {
    disposed = true; incomingUnsub?.(); cleanup("ended");
  }

  return {
    listenForIncomingCalls, startCall, acceptCall, rejectCall,
    requestVideoUpgrade, respondToVideoUpgrade,
    toggleMute, toggleCamera, switchCamera, setSpeaker, endCall, dispose,
    getState: () => ({ ...state })
  };
}
