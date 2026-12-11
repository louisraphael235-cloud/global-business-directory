import test from "node:test";
import assert from "node:assert/strict";
import { createCallSession } from "./session.mjs";

function harness({ mediaDevicesOverride } = {}) {
  const calls = [];
  const listeners = [];
  const tracks = kind => [{ kind, enabled: true, stopped: false, stop() { this.stopped = true; }, getSettings: () => ({ facingMode: "user" }) }];
  class Stream {
    constructor(items = []) { this.items = [...items]; }
    getTracks() { return this.items; }
    getAudioTracks() { return this.items.filter(t => t.kind === "audio"); }
    getVideoTracks() { return this.items.filter(t => t.kind === "video"); }
    addTrack(track) { this.items.push(track); }
    removeTrack(track) { this.items = this.items.filter(t => t !== track); }
  }
  const mediaDevices = {
    async getUserMedia(constraints) {
      const items = [...(constraints.audio ? tracks("audio") : []), ...(constraints.video ? tracks("video") : [])];
      const stream = new Stream(items);
      calls.push(["media", constraints, stream]);
      return stream;
    }
  };
  class Peer {
    constructor() { this.senders = []; this.connectionState = "new"; this.closed = false; }
    addTrack(track, stream) { this.senders.push({ track, stream, replaceTrack: async next => { this.track = next; } }); }
    getSenders() { return this.senders; }
    async createOffer() { return { type: "offer", sdp: "offer-sdp" }; }
    async createAnswer() { return { type: "answer", sdp: "answer-sdp" }; }
    async setLocalDescription(value) { this.localDescription = value; }
    async setRemoteDescription(value) { this.remoteDescription = value; }
    async addIceCandidate(value) { (this.candidates ||= []).push(value); }
    close() { this.closed = true; }
  }
  const repo = {
    async createCall(input, user) { calls.push(["create", input, user]); return { id: "call-1" }; },
    async acceptCall(id, uid) { calls.push(["accept", id, uid]); },
    async rejectCall(id, uid) { calls.push(["reject", id, uid]); },
    async endCall(id, uid) { calls.push(["end", id, uid]); },
    async upgradeToVideo(id, uid) { calls.push(["upgrade", id, uid]); },
    async writeSignal(...args) { calls.push(["signal", ...args]); },
    watchSignals(id, next, error) { listeners.push({ id, next, error }); return () => calls.push(["unwatch", id]); }
  };
  const session = createCallSession({
    callRepository: repo, currentUser: { uid: "u1", displayName: "Caller" },
    mediaDevices: mediaDevicesOverride || mediaDevices, RTCPeerConnectionImpl: Peer, MediaStreamImpl: Stream
  });
  return { calls, listeners, session, Peer };
}

test("outgoing call creates call, gets media, prepares offer and listens for signals", async () => {
  const { calls, listeners, session } = harness();
  const call = await session.startOutgoing({
    conversationId: "c1", calleeId: "u2", calleeName: "Receiver",
    participants: ["u1", "u2"], callType: "voice"
  });
  assert.equal(call.id, "call-1");
  assert.equal(session.state, "connecting");
  assert.ok(session.peerConnection);
  assert.equal(listeners.length, 1);
  const offer = calls.find(item => item[0] === "signal" && item[4] === "offer");
  assert.equal(offer[5].type, "offer");
});

test("incoming call is accepted and media is prepared", async () => {
  const { calls, session } = harness();
  const call = await session.answerIncoming({
    id: "call-2", callerId: "u2", calleeId: "u1", callType: "video", status: "ringing"
  });
  assert.equal(call.id, "call-2");
  assert.equal(session.state, "connecting");
  assert.ok(calls.some(item => item[0] === "accept"));
  assert.equal(session.localStream.getVideoTracks().length, 1);
});

test("incoming answer rejects calls addressed to another account", async () => {
  const { session } = harness();
  await assert.rejects(session.answerIncoming({
    id: "c", callerId: "u2", calleeId: "u9", status: "ringing", callType: "voice"
  }), /cannot be answered/);
});

test("microphone and camera controls toggle local tracks", async () => {
  const { session } = harness();
  await session.startOutgoing({
    conversationId: "c1", calleeId: "u2", participants: ["u1", "u2"], callType: "video"
  });
  await session.setMuted(true);
  await session.setCameraEnabled(false);
  assert.equal(session.localStream.getAudioTracks()[0].enabled, false);
  assert.equal(session.localStream.getVideoTracks()[0].enabled, false);
});

test("end releases media, peer connection and signal listener", async () => {
  const { calls, session } = harness();
  await session.startOutgoing({
    conversationId: "c1", calleeId: "u2", participants: ["u1", "u2"], callType: "voice"
  });
  const peer = session.peerConnection;
  const stream = session.localStream;
  await session.end();
  assert.equal(session.state, "ended");
  assert.equal(peer.closed, true);
  assert.ok(stream.getTracks().every(track => track.stopped));
  assert.ok(calls.some(item => item[0] === "unwatch"));
  assert.equal(session.localStream, null);
});

test("signal listener applies remote offer and answers it", async () => {
  const { calls, listeners, session } = harness();
  await session.answerIncoming({
    id: "call-2", callerId: "u2", calleeId: "u1", callType: "voice", status: "ringing"
  });
  listeners[0].next({ docs: [{ id: "offer", data: () => ({
    senderId: "u2", recipientId: "u1", kind: "offer", payload: { type: "offer", sdp: "remote" }
  }) }] });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(session.peerConnection.remoteDescription.sdp, "remote");
  assert.ok(calls.some(item => item[0] === "signal" && item[4] === "answer"));
});

test("outgoing media permission failure ends the ringing Firestore call", async () => {
  const { calls, session } = harness({
    mediaDevicesOverride: { getUserMedia: async () => { throw new Error("Permission denied"); } }
  });
  await assert.rejects(session.startOutgoing({
    conversationId: "c1", calleeId: "u2", participants: ["u1", "u2"], callType: "voice"
  }), /Permission denied/);
  assert.ok(calls.some(item => item[0] === "end" && item[1] === "call-1" && item[2] === "u1"));
});

test("incoming media permission failure ends the accepted call", async () => {
  const { calls, session } = harness({
    mediaDevicesOverride: { getUserMedia: async () => { throw new Error("Camera permission denied"); } }
  });
  await assert.rejects(session.answerIncoming({
    id: "call-2", callerId: "u2", calleeId: "u1", callType: "video", status: "ringing"
  }), /Camera permission denied/);
  assert.ok(calls.some(item => item[0] === "end" && item[1] === "call-2" && item[2] === "u1"));
});
