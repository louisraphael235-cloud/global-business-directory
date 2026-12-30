import test from "node:test";
import assert from "node:assert/strict";
import { buildMessageNotification, buildCallNotification } from "../src/private-activity-notifications.js";

test("message notification contains no message body or private profile fields", () => {
  const n=buildMessageNotification({actorUid:"a",recipientUid:"b",conversationId:"c",actorName:"Alex",createdAt:"SERVER_TIMESTAMP"});
  assert.deepEqual(n,{recipientUid:"b",actorUid:"a",actorName:"Alex",type:"message",targetType:"conversation",targetId:"c",createdAt:"SERVER_TIMESTAMP",readAt:null,schemaVersion:1});
  assert.equal("text" in n,false);
  assert.equal(buildMessageNotification({actorUid:"b",recipientUid:"b",conversationId:"c",createdAt:1}),null);
  assert.equal(buildMessageNotification({actorUid:"a",recipientUid:"b",conversationId:"nested/path",createdAt:1}),null);
  assert.equal(buildMessageNotification({actorUid:"a",recipientUid:"b",conversationId:"c",actorName:"x".repeat(140),createdAt:1}).actorName.length,100);
});

test("call event notifications are minimal and validated", () => {
  const n=buildCallNotification({type:"missed_call",actorUid:"a",recipientUid:"b",callId:"call1",conversationId:"c",callType:"video",createdAt:"SERVER_TIMESTAMP"});
  assert.equal(n.type,"missed_call");
  assert.equal(n.callType,"video");
  assert.equal("payload" in n,false);
  assert.equal(buildCallNotification({type:"ringing",actorUid:"a",recipientUid:"b",callId:"call1",conversationId:"c",createdAt:1}),null);
});
