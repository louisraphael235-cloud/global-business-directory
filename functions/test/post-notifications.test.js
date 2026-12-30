import test from "node:test";
import assert from "node:assert/strict";
import { newlyAddedLikeActors, resolvePostNotificationRecipient, buildPostActivityNotification } from "../src/post-notifications.js";

test("detects only newly added unique like actors", () => {
  assert.deepEqual(newlyAddedLikeActors(["a", "b"], ["a", "b", "c", "c"]), ["c"]);
  assert.deepEqual(newlyAddedLikeActors([], ["x"]), ["x"]);
});

test("resolves member and approved business post recipients", () => {
  assert.deepEqual(resolvePostNotificationRecipient({ authorId: "member" }), { recipientUid: "member", targetType: "post" });
  assert.deepEqual(resolvePostNotificationRecipient({ authorId: "creator", authorType: "business", businessId: "shop" }, { ownerId: "owner", status: "approved" }), { recipientUid: "owner", targetType: "business", businessId: "shop" });
  assert.equal(resolvePostNotificationRecipient({ authorId: "creator", authorType: "business", businessId: "shop" }, { ownerId: "owner", status: "pending" }), null);
});

test("builds minimal like and comment notifications without private data", () => {
  const base = { actorUid: "actor", recipientUid: "owner", targetId: "post1", createdAt: "SERVER_TIMESTAMP", actorName: "Alex" };
  assert.deepEqual(buildPostActivityNotification({ ...base, type: "like" }), {
    recipientUid: "owner", actorUid: "actor", actorName: "Alex", type: "like", targetType: "post", targetId: "post1", createdAt: "SERVER_TIMESTAMP", readAt: null, schemaVersion: 1
  });
  const comment = buildPostActivityNotification({ ...base, type: "comment", targetType: "business", businessId: "shop", commentText: "Hello".repeat(50) });
  assert.equal(comment.businessId, "shop");
  assert.equal(comment.commentText.length, 200);
  assert.equal("email" in comment, false);
  assert.equal(buildPostActivityNotification({ ...base, actorUid: "owner", type: "like" }), null);
});
