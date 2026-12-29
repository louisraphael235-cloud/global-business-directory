import test from "node:test";
import assert from "node:assert/strict";
import { followCountDeltas, normalizeFollow } from "../src/follow-counts.js";

test("normalizes only valid user and business follow edges", () => {
  assert.deepEqual(normalizeFollow({ followerId: "A", targetId: "B", targetType: "user" }), { followerId: "A", targetId: "B", targetType: "user" });
  assert.equal(normalizeFollow({ followerId: "A", targetId: "B", targetType: "unknown" }), null);
  assert.equal(normalizeFollow({ followerId: "A", targetId: "A", targetType: "user" }), null);
});
test("new user follow increments target followers and follower following", () => {
  assert.deepEqual(followCountDeltas(null, { followerId: "A", targetId: "B", targetType: "user" }), [
    { path: "publicConnectionStats/B", field: "followersCount", amount: 1 },
    { path: "publicConnectionStats/A", field: "followingCount", amount: 1 }
  ]);
});
test("deleted user follow decrements both aggregate counts", () => {
  assert.deepEqual(followCountDeltas({ followerId: "A", targetId: "B", targetType: "user" }, null), [
    { path: "publicConnectionStats/B", field: "followersCount", amount: -1 },
    { path: "publicConnectionStats/A", field: "followingCount", amount: -1 }
  ]);
});
test("business follow changes only the business aggregate", () => {
  assert.deepEqual(followCountDeltas(null, { followerId: "A", targetId: "Shop", targetType: "business" }), [
    { path: "publicBusinessStats/Shop", field: "followersCount", amount: 1 }
  ]);
});
test("duplicate or repeated delivery for the same edge produces no delta", () => {
  const edge = { followerId: "A", targetId: "B", targetType: "user" };
  assert.deepEqual(followCountDeltas(edge, edge), []);
});
test("edge identity change removes old counts and adds new counts", () => {
  assert.deepEqual(followCountDeltas({ followerId: "A", targetId: "B", targetType: "user" }, { followerId: "A", targetId: "C", targetType: "user" }), [
    { path: "publicConnectionStats/B", field: "followersCount", amount: -1 },
    { path: "publicConnectionStats/A", field: "followingCount", amount: -1 },
    { path: "publicConnectionStats/C", field: "followersCount", amount: 1 },
    { path: "publicConnectionStats/A", field: "followingCount", amount: 1 }
  ]);
});
