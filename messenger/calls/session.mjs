/**
 * WebRTC call-session controller.
 *
 * Browser APIs are injected so the session can be tested without devices.
 * Signaling persistence and call status changes are delegated to callRepository.
 */
export function createCallSession({
  callRepository,
  currentUser,
  mediaDevices = globalThis.navigator?.mediaDevices,
  RTCPeerConnectionImpl = globalThis.RTCPeerConnection,
  MediaStreamImpl = globalThis.MediaStream,
  rtcConfig = {},
  onState = () => {},
  onLocalStream = () => {},
  onRemoteStream = () => {},
  onError = () => {},
  onCallUpdate = () => {}
} = {}) {
  if (!callRepository) throw new TypeError("Call repository is required.");
  if (!currentUser?.uid) throw new TypeError("A signed-in user is required.");
  if (typeof RTCPeerConnectionImpl !== "function") throw new TypeError("WebRTC is not supported in this browser.");

  let state = "idle";
  let call = null;
  let peer = null;
  let localStream = null;
  let remoteStream = null;
  let stopSignals = null;
  let closed = false;
  let makingOffer = false;
  let remoteDescriptionReady = false;
  const queuedCandidates = [];
  const seenSignals = new Set();

  const emitState = next => { state = next; onState(next, call); };
  const otherMember = () => call.callerId === currentUser.uid ? call.calleeId : call.callerId;
  const ensureOpen = () => { if (closed) throw new Error("This call session has been closed."); };
  const mediaConstraints = type => ({
    audio: true,
    video: type === "video" ? { facingMode: "user" } : false
  });

  async function acquireMedia(type) {
    if (!mediaDevices?.getUserMedia) throw new Error("Microphone and camera access are not available in this browser.");
    localStream = await mediaDevices.getUserMedia(mediaConstraints(type));
    onLocalStream(localStream);
    return localStream;
  }

  function makePeer() {
    if (peer) return peer;
    peer = new RTCPeerConnectionImpl(rtcConfig);
    if (localStream) {
      for (const track of localStream.getTracks()) peer.addTrack(track, localStream);
    }
    peer.ontrack = event => {
      const incoming = event.streams?.[0];
      if (incoming) remoteStream = incoming;
      else if (MediaStreamImpl) {
        remoteStream ||= new MediaStreamImpl();
        if (event.track && !remoteStream.getTracks().includes(event.track)) remoteStream.addTrack(event.track);
      }
      if (remoteStream) onRemoteStream(remoteStream);
    };
    peer.onicecandidate = event => {
      if (!event.candidate || !call || closed) return;
      callRepository.writeSignal(call.id, currentUser, otherMember(), "ice",
        event.candidate.toJSON ? event.candidate.toJSON() : event.candidate)
        .catch(onError);
    };
    peer.onconnectionstatechange = () => {
      const connection = peer?.connectionState;
      if (connection === "connected" && state === "connecting") emitState("connected");
      if (connection === "failed" && !closed) {
        emitState("failed");
        onError(new Error("The call connection failed. Check your internet connection and try again."));
      }
      if (connection === "disconnected" && !closed) onCallUpdate({ connectionState: "disconnected" });
    };
    return peer;
  }

  async function applyQueuedCandidates() {
    if (!remoteDescriptionReady || !peer) return;
    while (queuedCandidates.length) {
      const candidate = queuedCandidates.shift();
      await peer.addIceCandidate(candidate);
    }
  }

  async function receiveSignal(signal) {
    if (!signal || signal.recipientId !== currentUser.uid || signal.senderId !== otherMember()) return;
    if (signal.id && seenSignals.has(signal.id)) return;
    if (signal.id) seenSignals.add(signal.id);
    const payload = signal.payload || {};
    try {
      if (signal.kind === "offer" || signal.kind === "upgrade-offer") {
        if (!peer) makePeer();
        await peer.setRemoteDescription(payload);
        remoteDescriptionReady = true;
        await applyQueuedCandidates();
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        await callRepository.writeSignal(call.id, currentUser, otherMember(),
          signal.kind === "upgrade-offer" ? "upgrade-answer" : "answer",
          peer.localDescription || answer,
          signal.kind === "upgrade-offer" ? {} : { fixedId: "answer" });
        if (signal.kind === "upgrade-offer") {
          call.callType = "video";
          onCallUpdate({ callType: "video" });
        }
        if (state === "ringing") emitState("connecting");
      } else if (signal.kind === "answer" || signal.kind === "upgrade-answer") {
        if (!peer) throw new Error("Received an answer before the call offer was prepared.");
        await peer.setRemoteDescription(payload);
        remoteDescriptionReady = true;
        await applyQueuedCandidates();
      } else if (signal.kind === "ice") {
        if (!peer || !remoteDescriptionReady) queuedCandidates.push(payload);
        else await peer.addIceCandidate(payload);
      }
    } catch (error) {
      onError(error);
      throw error;
    }
  }

  function listenForSignals() {
    if (stopSignals) stopSignals();
    stopSignals = callRepository.watchSignals(call.id, snapshot => {
      const docs = typeof snapshot?.docChanges === "function"
        ? snapshot.docChanges().filter(change => change.type === "added").map(change => change.doc)
        : typeof snapshot?.docs !== "undefined" ? snapshot.docs : [];
      for (const doc of docs) {
        const signal = { id: doc.id, ...(typeof doc.data === "function" ? doc.data() : doc) };
        receiveSignal(signal).catch(() => {});
      }
    }, onError);
  }

  async function startOutgoing({ conversationId, calleeId, calleeName, callerName, participants, callType }) {
    ensureOpen();
    if (state !== "idle") throw new Error("A call session is already active.");
    emitState("ringing");
    try {
      const ref = await callRepository.createCall(
        { conversationId, calleeId, calleeName, callerName, participants, callType }, currentUser);
      call = { id: ref.id, callerId: currentUser.uid, calleeId, callType, status: "ringing" };
      await acquireMedia(callType);
      makePeer();
      listenForSignals();
      makingOffer = true;
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await callRepository.writeSignal(call.id, currentUser, calleeId, "offer",
        peer.localDescription || offer, { fixedId: "offer" });
      makingOffer = false;
      emitState("connecting");
      return call;
    } catch (error) {
      makingOffer = false;
      emitState("failed");
      onError(error);
      if (call?.id) {
        try { await callRepository.endCall(call.id, currentUser.uid); } catch (statusError) { onError(statusError); }
      }
      await cleanup();
      throw error;
    }
  }

  async function answerIncoming(callData) {
    ensureOpen();
    if (state !== "idle") throw new Error("A call session is already active.");
    if (!callData?.id || callData.calleeId !== currentUser.uid || callData.status !== "ringing") {
      throw new Error("This incoming call cannot be answered by this account.");
    }
    call = { ...callData };
    emitState("ringing");
    try {
      await callRepository.acceptCall(call.id, currentUser.uid);
      await acquireMedia(call.callType);
      makePeer();
      listenForSignals();
      emitState("connecting");
      return call;
    } catch (error) {
      emitState("failed");
      onError(error);
      if (call?.id) {
        try { await callRepository.endCall(call.id, currentUser.uid); } catch (statusError) { onError(statusError); }
      }
      await cleanup();
      throw error;
    }
  }

  async function rejectIncoming(callData) {
    if (!callData?.id) throw new TypeError("Incoming call ID is required.");
    await callRepository.rejectCall(callData.id, currentUser.uid);
  }

  async function setMuted(muted) {
    ensureOpen();
    if (!localStream) throw new Error("Microphone is not active.");
    for (const track of localStream.getAudioTracks()) track.enabled = !muted;
    onCallUpdate({ muted: Boolean(muted) });
    return Boolean(muted);
  }

  async function setCameraEnabled(enabled) {
    ensureOpen();
    if (!localStream) throw new Error("Camera is not active.");
    for (const track of localStream.getVideoTracks()) track.enabled = Boolean(enabled);
    onCallUpdate({ cameraEnabled: Boolean(enabled) });
    return Boolean(enabled);
  }

  async function switchCamera() {
    ensureOpen();
    if (!localStream || !mediaDevices?.getUserMedia) throw new Error("Camera is not active.");
    const oldTracks = localStream.getVideoTracks();
    if (!oldTracks.length) throw new Error("This is an audio-only call.");
    const currentFacing = oldTracks[0].getSettings?.().facingMode;
    const nextFacing = currentFacing === "environment" ? "user" : "environment";
    const replacement = await mediaDevices.getUserMedia({ audio: false, video: { facingMode: nextFacing } });
    const nextTrack = replacement.getVideoTracks()[0];
    if (!nextTrack) throw new Error("The camera did not provide a video track.");
    const sender = peer?.getSenders?.().find(item => item.track?.kind === "video");
    if (sender?.replaceTrack) await sender.replaceTrack(nextTrack);
    else if (peer) peer.addTrack(nextTrack, replacement);
    for (const track of oldTracks) { track.stop(); localStream.removeTrack?.(track); }
    localStream.addTrack(nextTrack);
    onLocalStream(localStream);
    return nextFacing;
  }

  async function upgradeToVideo() {
    ensureOpen();
    if (!call || call.status !== "accepted" && state !== "connected" && state !== "connecting") {
      throw new Error("Video can only be enabled during an accepted call.");
    }
    if (call.callType === "video") return;
    const videoStream = await mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user" } });
    const track = videoStream.getVideoTracks()[0];
    if (!track) throw new Error("The camera did not provide a video track.");
    localStream.addTrack(track);
    const sender = peer.getSenders().find(item => item.track?.kind === "video");
    if (sender) await sender.replaceTrack(track);
    else peer.addTrack(track, videoStream);
    await callRepository.upgradeToVideo(call.id, currentUser.uid);
    call.callType = "video";
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    await callRepository.writeSignal(call.id, currentUser, otherMember(), "upgrade-offer",
      peer.localDescription || offer);
    onLocalStream(localStream);
    onCallUpdate({ callType: "video" });
  }

  async function end() {
    if (closed) return;
    emitState("ending");
    try { if (call?.id) await callRepository.endCall(call.id, currentUser.uid); }
    finally { await cleanup(); emitState("ended"); }
  }

  async function cleanup() {
    closed = true;
    if (stopSignals) { try { stopSignals(); } catch {} stopSignals = null; }
    if (peer) { try { peer.ontrack = null; peer.onicecandidate = null; peer.close(); } catch {} peer = null; }
    if (localStream) { for (const track of localStream.getTracks()) { try { track.stop(); } catch {} } localStream = null; }
    if (remoteStream) { for (const track of remoteStream.getTracks?.() || []) { try { track.stop(); } catch {} } remoteStream = null; }
    queuedCandidates.length = 0;
    onLocalStream(null);
    onRemoteStream(null);
  }

  return Object.freeze({
    startOutgoing, answerIncoming, rejectIncoming, setMuted, setCameraEnabled,
    switchCamera, upgradeToVideo, end, cleanup,
    get state() { return state; },
    get call() { return call; },
    get peerConnection() { return peer; },
    get localStream() { return localStream; },
    get remoteStream() { return remoteStream; }
  });
}
