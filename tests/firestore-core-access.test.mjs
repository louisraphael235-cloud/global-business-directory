import fs from "node:fs";
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp, arrayUnion, arrayRemove } from "firebase/firestore";

const projectId = "gbd-core-access-emulator";
const rulesPath = new URL("../firestore.rules.candidate", import.meta.url);
const rules = fs.readFileSync(rulesPath, "utf8");
const adminUid = "XWHEYBX7B0TMLIAC2UPhghngLZH3";
let env;

before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { rules } });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

async function seedUser(uid, extra = {}) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), `users/${uid}`), {
      uid, email: `${uid}@example.test`, displayName: uid,
      role: "customer", createdAt: new Date(), updatedAt: new Date(), ...extra
    });
  });
}

async function seedCommunitySavePost() {
  await seedUser("community-author");
  await seedUser("community-saver-a");
  await seedUser("community-saver-b");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "communityPosts/community-post-to-save"), {
      userId: "community-author", authorName: "Community Author", authorPhoto: "",
      text: "A community post to save.", imageUrl: "", status: "published",
      createdAt: new Date(), updatedAt: new Date()
    });
  });
}

test("a member can save a community post for their account", async () => {
  await seedCommunitySavePost();
  const db = env.authenticatedContext("community-saver-a").firestore();
  await assertSucceeds(updateDoc(doc(db, "communityPosts/community-post-to-save"), { savedBy: arrayUnion("community-saver-a") }));
  const saved = await assertSucceeds(getDoc(doc(db, "communityPosts/community-post-to-save")));
  assert.deepEqual(saved.data().savedBy, ["community-saver-a"]);
});

test("a member cannot add another account to a community post savedBy list", async () => {
  await seedCommunitySavePost();
  const db = env.authenticatedContext("community-saver-a").firestore();
  await assertFails(updateDoc(doc(db, "communityPosts/community-post-to-save"), { savedBy: arrayUnion("community-saver-b") }));
});

test("a member can remove only their own community post savedBy entry", async () => {
  await seedCommunitySavePost();
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "communityPosts/community-post-to-save"), { savedBy: ["community-saver-a", "community-saver-b"] });
  });
  const db = env.authenticatedContext("community-saver-a").firestore();
  await assertSucceeds(updateDoc(doc(db, "communityPosts/community-post-to-save"), { savedBy: arrayRemove("community-saver-a") }));
  const saved = await assertSucceeds(getDoc(doc(db, "communityPosts/community-post-to-save")));
  assert.deepEqual(saved.data().savedBy, ["community-saver-b"]);
});

test("a signed-in member can read their own private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext("member-a").firestore();
  const result = await assertSucceeds(getDoc(doc(db, "users/member-a")));
  assert.equal(result.data().uid, "member-a");
});

test("a regular member cannot read another member's private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext("member-b").firestore();
  await assertFails(getDoc(doc(db, "users/member-a")));
});

test("the configured administrator can read another member's private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext(adminUid).firestore();
  await assertSucceeds(getDoc(doc(db, "users/member-a")));
});

test("a disabled account cannot read its own private user document", async () => {
  await seedUser("disabled-member");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "accountControls/disabled-member"), {
      uid: "disabled-member", status: "disabled", reason: "test",
      disabledBy: adminUid, updatedAt: new Date()
    });
  });
  const db = env.authenticatedContext("disabled-member").firestore();
  await assertFails(getDoc(doc(db, "users/disabled-member")));
});

test("a signed-in active member can read a public profile", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicProfiles/member-a"), {
      userId: "member-a", displayName: "Member A", profilePhoto: "",
      coverPhoto: "", bio: "", updatedAt: new Date()
    });
  });
  const db = env.authenticatedContext("member-b").firestore();
  const result = await assertSucceeds(getDoc(doc(db, "publicProfiles/member-a")));
  assert.equal(result.data().userId, "member-a");
});

test("an unauthenticated visitor cannot read a public profile", async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "publicProfiles/member-a"), {
      userId: "member-a", displayName: "Member A", profilePhoto: "",
      coverPhoto: "", bio: "", updatedAt: new Date()
    });
  });
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "publicProfiles/member-a")));
});

test("a member cannot create a private user record for another UID", async () => {
  const db = env.authenticatedContext("member-a").firestore();
  await assertFails(setDoc(doc(db, "users/member-b"), {
    uid: "member-b", email: "member-b@example.test", displayName: "Member B",
    role: "customer", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("a member cannot delete their private user document", async () => {
  await seedUser("member-a");
  const db = env.authenticatedContext("member-a").firestore();
  const { deleteDoc } = await import("firebase/firestore");
  await assertFails(deleteDoc(doc(db, "users/member-a")));
});


async function seedMessageContext() {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    for (const uid of ["caller-a", "callee-b"]) {
      await setDoc(doc(db, `users/${uid}`), {
        uid, email: `${uid}@example.test`, displayName: uid,
        role: "customer", createdAt: new Date(), updatedAt: new Date()
      });
    }
    await setDoc(doc(db, "conversations/conversation-a"), {
      conversationType: "member", customerId: "caller-a", ownerId: "callee-b",
      participants: ["caller-a", "callee-b"], createdAt: new Date()
    });
    await setDoc(doc(db, "conversations/conversation-a/messages/message-a"), {
      senderId: "caller-a", senderName: "Caller A", text: "A message",
      createdAt: new Date()
    });
  });
}

test("a participant can delete a message for themselves without removing it for the other participant", async () => {
  await seedMessageContext();
  const caller = env.authenticatedContext("caller-a").firestore();
  const callee = env.authenticatedContext("callee-b").firestore();
  await assertSucceeds(updateDoc(doc(caller, "conversations/conversation-a/messages/message-a"), "hiddenFor.caller-a", true));
  const callerView = await assertSucceeds(getDoc(doc(caller, "conversations/conversation-a/messages/message-a")));
  const calleeView = await assertSucceeds(getDoc(doc(callee, "conversations/conversation-a/messages/message-a")));
  assert.equal(callerView.data().hiddenFor["caller-a"], true);
  assert.equal(calleeView.data().text, "A message");
  assert.equal(calleeView.data().hiddenFor["caller-a"], true);
});

test("a participant cannot hide a message for the other participant", async () => {
  await seedMessageContext();
  const caller = env.authenticatedContext("caller-a").firestore();
  await assertFails(updateDoc(doc(caller, "conversations/conversation-a/messages/message-a"), "hiddenFor.callee-b", true));
});

test("a participant cannot clear their existing hidden-message flag", async () => {
  await seedMessageContext();
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "conversations/conversation-a/messages/message-a"), {
      hiddenFor: { "caller-a": true }
    });
  });
  const caller = env.authenticatedContext("caller-a").firestore();
  await assertFails(updateDoc(doc(caller, "conversations/conversation-a/messages/message-a"), "hiddenFor.caller-a", false));
});


async function createForwardedMedia({ mediaType, mediaUrl = "https://res.cloudinary.com/xx3luuyj/video/upload/test-file", durationSeconds } = {}) {
  await seedMessageContext();
  const db = env.authenticatedContext("caller-a").firestore();
  const message = {
    senderId: "caller-a", senderName: "Caller A", text: "",
    mediaType, mediaUrl, forwarded: true, forwardedFrom: "Original sender",
    createdAt: serverTimestamp()
  };
  if (durationSeconds !== undefined) message.durationSeconds = durationSeconds;
  return setDoc(doc(db, "conversations/conversation-a/messages/forwarded-media"), message);
}

test("a participant can forward a photo attachment", async () => {
  await assertSucceeds(createForwardedMedia({
    mediaType: "image",
    mediaUrl: "https://res.cloudinary.com/xx3luuyj/image/upload/photo.jpg"
  }));
});

test("a participant can forward a voice note with a valid duration", async () => {
  await assertSucceeds(createForwardedMedia({
    mediaType: "audio",
    mediaUrl: "https://res.cloudinary.com/xx3luuyj/video/upload/voice.webm",
    durationSeconds: 42
  }));
});

test("a forwarded voice note without a duration is rejected", async () => {
  await assertFails(createForwardedMedia({ mediaType: "audio" }));
});

test("a forwarded voice note over five minutes is rejected", async () => {
  await assertFails(createForwardedMedia({ mediaType: "audio", durationSeconds: 301 }));
});

test("a forwarded attachment from an untrusted host is rejected", async () => {
  await assertFails(createForwardedMedia({
    mediaType: "image",
    mediaUrl: "https://example.com/not-a-cloudinary-upload.jpg"
  }));
});

test("both participants can save and read a permanent regular message", async () => {
  await seedMessageContext();
  const sender = env.authenticatedContext("caller-a").firestore();
  const recipient = env.authenticatedContext("callee-b").firestore();
  const messageRef = doc(sender, "conversations/conversation-a/messages/permanent-message");
  await assertSucceeds(setDoc(messageRef, {
    senderId: "caller-a", senderName: "Caller A",
    text: "This message must remain available after reopening the chat.",
    createdAt: serverTimestamp()
  }));
  const senderRead = await assertSucceeds(getDoc(messageRef));
  const recipientRead = await assertSucceeds(getDoc(doc(recipient, "conversations/conversation-a/messages/permanent-message")));
  assert.equal(senderRead.data().text, "This message must remain available after reopening the chat.");
  assert.equal(recipientRead.data().text, senderRead.data().text);
});

test("a nonparticipant cannot read a conversation message", async () => {
  await seedMessageContext();
  await seedUser("outsider-c");
  const outsider = env.authenticatedContext("outsider-c").firestore();
  await assertFails(getDoc(doc(outsider, "conversations/conversation-a/messages/message-a")));
});

test("a participant cannot save a message pretending to be the other participant", async () => {
  await seedMessageContext();
  const sender = env.authenticatedContext("caller-a").firestore();
  await assertFails(setDoc(doc(sender, "conversations/conversation-a/messages/spoofed-message"), {
    senderId: "callee-b", senderName: "Callee B",
    text: "Spoofed sender", createdAt: serverTimestamp()
  }));
});

async function seedCallContext({ status, accepted = false, callType = "voice", participants = ["caller-a", "callee-b"] }) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    // Call and conversation reads are protected by isActiveUser(); seed both
    // participants as active members so these tests exercise call-event rules.
    for (const uid of participants) {
      await setDoc(doc(db, `users/${uid}`), {
        uid, email: `${uid}@example.test`, displayName: uid,
        role: "customer", createdAt: new Date(), updatedAt: new Date()
      });
    }
    await setDoc(doc(db, "conversations/conversation-a"), {
      conversationType: "member", businessId: "", businessName: "",
      customerId: "caller-a", customerName: "Caller A",
      ownerId: "callee-b", ownerName: "Callee B",
      participants, lastMessage: "", createdAt: new Date(), lastMessageAt: new Date()
    });
    const call = {
      conversationId: "conversation-a", callerId: "caller-a", calleeId: "callee-b",
      callerName: "Caller A", calleeName: "Callee B", participants,
      callType, status, createdAt: new Date()
    };
    if (accepted) call.acceptedAt = new Date();
    await setDoc(doc(db, "calls/call-a"), call);
  });
}

async function createCallHistoryEvent({
  status, accepted = false, eventStatus, duration,
  uid = "caller-a", direction = "caller", audienceUid = uid,
  callType = "voice", extra = {}
}) {
  await seedCallContext({ status, accepted, callType });
  const db = env.authenticatedContext(uid).firestore();
  await assertSucceeds(getDoc(doc(db, "calls/call-a")));
  await assertSucceeds(getDoc(doc(db, "conversations/conversation-a")));
  const isCaller = direction === "caller";
  const message = {
    senderId: uid, senderName: isCaller ? "Caller A" : "Callee B",
    text: eventStatus === "completed" ? "Call · 00:12" : "Call event",
    createdAt: serverTimestamp(), callEvent: true,
    callAudienceUid: audienceUid, callDirection: direction,
    callPeerName: isCaller ? "Callee B" : "Caller A", callType,
    callStatus: eventStatus, callId: "call-a", ...extra
  };
  if (duration !== undefined) message.callDurationSeconds = duration;
  return setDoc(doc(db, `conversations/conversation-a/messages/call-a-${uid}`), message);
}

test("caller can save a validated missed-call history event", async () => {
  await assertSucceeds(createCallHistoryEvent({
    status: "ended", eventStatus: "missed"
  }));
});

test("caller can save a validated declined-call history event", async () => {
  await assertSucceeds(createCallHistoryEvent({
    status: "rejected", eventStatus: "declined"
  }));
});

test("caller can save a completed-call event with bounded duration", async () => {
  await assertSucceeds(createCallHistoryEvent({
    status: "ended", accepted: true, eventStatus: "completed", duration: 12
  }));
});

test("caller cannot save a completed-call event without an accepted call", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", eventStatus: "completed", duration: 12
  }));
});

test("caller cannot save a completed-call event with an excessive duration", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", accepted: true, eventStatus: "completed", duration: 86401
  }));
});

test("callee can save a missed incoming voice-call event for their own history", async () => {
  await assertSucceeds(createCallHistoryEvent({
    status: "ended", eventStatus: "missed", uid: "callee-b", direction: "callee", callType: "voice"
  }));
});

test("callee can save a declined incoming video-call event for their own history", async () => {
  await assertSucceeds(createCallHistoryEvent({
    status: "rejected", eventStatus: "declined", uid: "callee-b", direction: "callee", callType: "video"
  }));
});

test("callee can save a completed video-call event with bounded duration", async () => {
  await assertSucceeds(createCallHistoryEvent({
    status: "ended", accepted: true, eventStatus: "completed", duration: 37,
    uid: "callee-b", direction: "callee", callType: "video"
  }));
});

test("caller can save a validated missed video-call event", async () => {
  await assertSucceeds(createCallHistoryEvent({
    status: "ended", eventStatus: "missed", callType: "video"
  }));
});

test("a call history event cannot be written into another participant's audience", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", eventStatus: "missed", audienceUid: "callee-b"
  }));
});

test("a caller cannot claim the callee direction in their call history", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", eventStatus: "missed", direction: "callee"
  }));
});

test("a callee cannot claim the caller direction in their call history", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", eventStatus: "missed", uid: "callee-b", direction: "caller"
  }));
});

test("a call history event rejects an invalid call type", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", eventStatus: "missed", callType: "screen-share"
  }));
});

test("a call history event rejects unapproved extra fields", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", eventStatus: "missed", extra: { privateNote: "not allowed" }
  }));
});

test("a callee cannot save a completed event before accepting the call", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", eventStatus: "completed", duration: 12,
    uid: "callee-b", direction: "callee", callType: "voice"
  }));
});

test("a callee cannot save a completed event with a negative duration", async () => {
  await assertFails(createCallHistoryEvent({
    status: "ended", accepted: true, eventStatus: "completed", duration: -1,
    uid: "callee-b", direction: "callee", callType: "video"
  }));
});


async function updateCallAs(uid, patch) {
  const db = env.authenticatedContext(uid).firestore();
  return updateDoc(doc(db, "calls/call-a"), {
    ...patch, updatedAt: serverTimestamp()
  });
}

test("callee can accept a ringing call", async () => {
  await seedCallContext({ status: "ringing" });
  await assertSucceeds(updateCallAs("callee-b", {
    status: "accepted", acceptedAt: serverTimestamp()
  }));
});

test("caller cannot accept a ringing call on behalf of the callee", async () => {
  await seedCallContext({ status: "ringing" });
  await assertFails(updateCallAs("caller-a", {
    status: "accepted", acceptedAt: serverTimestamp()
  }));
});

test("callee can decline a ringing call", async () => {
  await seedCallContext({ status: "ringing" });
  await assertSucceeds(updateCallAs("callee-b", {
    status: "rejected", rejectedAt: serverTimestamp()
  }));
});

test("caller can end a ringing call and save missed-call state", async () => {
  await seedCallContext({ status: "ringing" });
  await assertSucceeds(updateCallAs("caller-a", {
    status: "ended", endedAt: serverTimestamp(), durationSeconds: 0
  }));
});

test("either participant can end an accepted call with bounded duration", async () => {
  await seedCallContext({ status: "accepted", accepted: true });
  await assertSucceeds(updateCallAs("caller-a", {
    status: "ended", endedAt: serverTimestamp(), durationSeconds: 42
  }));
});

test("an accepted voice call can be upgraded to video", async () => {
  await seedCallContext({ status: "accepted", accepted: true });
  await assertSucceeds(updateCallAs("callee-b", { callType: "video" }));
});

test("a participant cannot set an excessive call duration", async () => {
  await seedCallContext({ status: "accepted", accepted: true });
  await assertFails(updateCallAs("caller-a", {
    status: "ended", endedAt: serverTimestamp(), durationSeconds: 86401
  }));
});


async function writeSignalAs(uid, signalId, signal) {
  const db = env.authenticatedContext(uid).firestore();
  return setDoc(doc(db, `calls/call-a/signaling/${signalId}`), {
    senderId: uid, recipientId: uid === "caller-a" ? "callee-b" : "caller-a",
    createdAt: serverTimestamp(), ...signal
  });
}

test("caller can publish a call offer to the callee", async () => {
  await seedCallContext({ status: "ringing" });
  await assertSucceeds(writeSignalAs("caller-a", "offer", {
    kind: "offer", payload: { type: "offer", sdp: "test-offer" }
  }));
});

test("callee can publish an answer to the caller", async () => {
  await seedCallContext({ status: "accepted", accepted: true });
  await assertSucceeds(writeSignalAs("callee-b", "answer", {
    kind: "answer", payload: { type: "answer", sdp: "test-answer" }
  }));
});

test("a nonparticipant cannot publish call signaling", async () => {
  await seedCallContext({ status: "ringing" });
  await seedUser("outsider-c");
  const db = env.authenticatedContext("outsider-c").firestore();
  await assertFails(setDoc(doc(db, "calls/call-a/signaling/offer"), {
    senderId: "outsider-c", recipientId: "caller-a", kind: "offer",
    payload: { type: "offer", sdp: "forged" }, createdAt: serverTimestamp()
  }));
});

test("a participant cannot send call signaling to a nonparticipant", async () => {
  await seedCallContext({ status: "ringing" });
  const db = env.authenticatedContext("caller-a").firestore();
  await assertFails(setDoc(doc(db, "calls/call-a/signaling/offer"), {
    senderId: "caller-a", recipientId: "outsider-c", kind: "offer",
    payload: { type: "offer", sdp: "forged" }, createdAt: serverTimestamp()
  }));
});

test("a caller cannot spoof the callee as the signaling sender", async () => {
  await seedCallContext({ status: "ringing" });
  const db = env.authenticatedContext("caller-a").firestore();
  await assertFails(setDoc(doc(db, "calls/call-a/signaling/offer"), {
    senderId: "callee-b", recipientId: "caller-a", kind: "offer",
    payload: { type: "offer", sdp: "forged" }, createdAt: serverTimestamp()
  }));
});

test("an offer must use the canonical offer signaling document ID", async () => {
  await seedCallContext({ status: "ringing" });
  const db = env.authenticatedContext("caller-a").firestore();
  await assertFails(setDoc(doc(db, "calls/call-a/signaling/offer-copy"), {
    senderId: "caller-a", recipientId: "callee-b", kind: "offer",
    payload: { type: "offer", sdp: "duplicate" }, createdAt: serverTimestamp()
  }));
});


async function seedSavePostContext() {
  await seedUser("post-owner");
  await seedUser("saver-a");
  await seedUser("saver-b");
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "posts/post-to-save"), {
      authorId: "post-owner", authorName: "Post Owner", authorPhoto: "",
      text: "A post that members can save.", city: "", country: "",
      area: "", location: "", images: [], likes: [], createdAt: new Date()
    });
  });
}

test("a member can save a post to their account and read the saved state", async () => {
  await seedSavePostContext();
  const db = env.authenticatedContext("saver-a").firestore();
  const postRef = doc(db, "posts/post-to-save");
  await assertSucceeds(updateDoc(postRef, { savedBy: arrayUnion("saver-a") }));
  const saved = await assertSucceeds(getDoc(postRef));
  assert.deepEqual(saved.data().savedBy, ["saver-a"]);
});

test("two members can save the same post independently without overwriting each other", async () => {
  await seedSavePostContext();
  const a = env.authenticatedContext("saver-a").firestore();
  const b = env.authenticatedContext("saver-b").firestore();
  await assertSucceeds(updateDoc(doc(a, "posts/post-to-save"), { savedBy: arrayUnion("saver-a") }));
  await assertSucceeds(updateDoc(doc(b, "posts/post-to-save"), { savedBy: arrayUnion("saver-b") }));
  const result = await assertSucceeds(getDoc(doc(a, "posts/post-to-save")));
  assert.deepEqual(new Set(result.data().savedBy), new Set(["saver-a", "saver-b"]));
});

test("a member cannot save a post on behalf of another account", async () => {
  await seedSavePostContext();
  const db = env.authenticatedContext("saver-a").firestore();
  await assertFails(updateDoc(doc(db, "posts/post-to-save"), { savedBy: arrayUnion("saver-b") }));
});

test("a member can remove only their own saved-post entry", async () => {
  await seedSavePostContext();
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), "posts/post-to-save"), {
      savedBy: ["saver-a", "saver-b"]
    });
  });
  const a = env.authenticatedContext("saver-a").firestore();
  await assertSucceeds(updateDoc(doc(a, "posts/post-to-save"), { savedBy: arrayRemove("saver-a") }));
  const result = await assertSucceeds(getDoc(doc(a, "posts/post-to-save")));
  assert.deepEqual(result.data().savedBy, ["saver-b"]);
});
