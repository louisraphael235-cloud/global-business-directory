import test from "node:test";
import assert from "node:assert/strict";
import { validateMessagePayload, validateCallCreate, validateTwoPartyConversation, MESSENGER_CAPABILITIES } from "./contracts.mjs";

const timestamp = { __serverTimestampPlaceholder: true };

test("accepts a basic text message within the existing rules", () => {
  const result = validateMessagePayload({ senderId: "u1", senderName: "Member", text: "Hello", createdAt: timestamp }, { currentUid: "u1" });
  assert.equal(result.valid, true, result.errors.join("; "));
});

test("rejects unsupported video attachments", () => {
  const result = validateMessagePayload({ senderId: "u1", senderName: "Member", text: "", mediaType: "video", mediaUrl: "https://res.cloudinary.com/xx3luuyj/video/upload/demo.mp4", createdAt: timestamp }, { currentUid: "u1" });
  assert.equal(result.valid, false);
});

test("rejects fields not allowed by Firestore rules", () => {
  const result = validateMessagePayload({ senderId: "u1", senderName: "Member", text: "Hi", createdAt: timestamp, reactions: [] }, { currentUid: "u1" });
  assert.equal(result.valid, false);
});

test("accepts a valid two-party call request", () => {
  const result = validateCallCreate({ conversationId: "c1", callerId: "u1", calleeId: "u2", participants: ["u1", "u2"], callType: "voice", status: "ringing" }, "u1");
  assert.equal(result.valid, true);
});

test("rejects a call with an unrelated participant", () => {
  const result = validateCallCreate({ conversationId: "c1", callerId: "u1", calleeId: "u2", participants: ["u1", "u3"], callType: "voice", status: "ringing" }, "u1");
  assert.equal(result.valid, false);
});

test("accepts the existing member conversation shape", () => {
  assert.equal(validateTwoPartyConversation({ customerId: "u1", ownerId: "u2", participants: ["u1", "u2"] }, "u1"), true);
});

test("documents currently unsupported capabilities instead of silently writing them", () => {
  assert.equal(MESSENGER_CAPABILITIES.videoAttachments, false);
  assert.equal(MESSENGER_CAPABILITIES.deleteForMe, false);
});
