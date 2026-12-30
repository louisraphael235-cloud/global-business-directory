import test from "node:test";
import assert from "node:assert/strict";
import { buildFollowNotification, isActiveNotificationAccount, isBlockedFollowPair } from "../src/follow-notifications.js";

const base = {
  followId: "actor_user_recipient",
  follow: { followerId: "actor", targetId: "recipient", targetType: "user" },
  actorUid: "actor", recipientUid: "recipient",
  actorProfile: { displayName: "Alex" }, recipientName: "Sam",
  createdAt: "SERVER_TIMESTAMP"
};

test("builds a minimal user-follow notification for the followed member", () => {
  assert.deepEqual(buildFollowNotification(base), {
    recipientUid: "recipient", actorUid: "actor", actorName: "Alex",
    type: "follow", targetType: "user", targetId: "recipient",
    recipientName: "Sam", createdAt: "SERVER_TIMESTAMP", readAt: null, schemaVersion: 1
  });
});

test("business follow notifies the approved business owner, not the business document ID", () => {
  const notification = buildFollowNotification({
    ...base,
    followId: "actor_business_shop",
    follow: { followerId: "actor", targetId: "shop", targetType: "business" },
    recipientUid: "owner",
    business: { ownerId: "owner", businessName: "Shop", status: "approved" }
  });
  assert.equal(notification.recipientUid, "owner");
  assert.equal(notification.targetId, "shop");
  assert.equal(notification.targetName, "Shop");
});

test("does not notify for self-follow, malformed edges, or unapproved businesses", () => {
  assert.equal(buildFollowNotification({ ...base, recipientUid: "actor" }), null);
  assert.equal(buildFollowNotification({ ...base, follow: { ...base.follow, followerId: "other" } }), null);
  assert.equal(buildFollowNotification({
    ...base, follow: { followerId: "actor", targetId: "shop", targetType: "business" },
    business: { ownerId: "recipient", status: "pending" }
  }), null);
});

test("active account policy treats missing controls as legacy active and rejects non-active controls", () => {
  assert.equal(isActiveNotificationAccount(false, undefined), true);
  assert.equal(isActiveNotificationAccount(true, "active"), true);
  assert.equal(isActiveNotificationAccount(true, "suspended"), false);
});

test("blocked relationships suppress follow notifications in either direction", () => {
  assert.equal(isBlockedFollowPair("actor", ["recipient"], "recipient", []), true);
  assert.equal(isBlockedFollowPair("actor", [], "recipient", ["actor"]), true);
  assert.equal(isBlockedFollowPair("actor", [], "recipient", []), false);
});

test("notification payload never copies email, phone, or residential address", () => {
  const notification = buildFollowNotification({
    ...base,
    actorProfile: { displayName: "Alex", email: "private@example.test", phoneNumber: "+15550000000", residentialAddress: "Private" }
  });
  assert.equal("email" in notification, false);
  assert.equal("phoneNumber" in notification, false);
  assert.equal("residentialAddress" in notification, false);
});
