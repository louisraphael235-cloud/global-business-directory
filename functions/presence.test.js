import test from "node:test";
import assert from "node:assert/strict";
import {
  calculatePublicPresence,
  isFreshConnection,
  pruneStaleConnections
} from "./presence-core.js";

const now = 1_800_000_000_000;
const fresh = { state: "online", lastChanged: now - 30_000 };

test("publishes only a minimal online projection for a fresh connection", () => {
  assert.deepEqual(
    calculatePublicPresence({ settings: { showOnlineStatus: true }, connections: { a: fresh } }, now),
    { online: true, updatedAt: now }
  );
});

test("missing visibility preference preserves the existing visible-by-default behavior", () => {
  assert.deepEqual(
    calculatePublicPresence({ connections: { a: fresh } }, now),
    { online: true, updatedAt: now }
  );
});

test("disabled visibility suppresses public status even with an active connection", () => {
  assert.equal(
    calculatePublicPresence({ settings: { showOnlineStatus: false }, connections: { a: fresh } }, now),
    null
  );
});

test("one fresh device keeps the member online when another device is stale", () => {
  const connections = {
    old: { state: "online", lastChanged: now - 120_000 },
    current: fresh
  };
  assert.ok(calculatePublicPresence({ connections }, now));
});

test("stale, future-dated and malformed sessions are not considered online", () => {
  assert.equal(isFreshConnection({ state: "online", lastChanged: now - 90_001 }, now), false);
  assert.equal(isFreshConnection({ state: "online", lastChanged: now + 1 }, now), false);
  assert.equal(isFreshConnection({ state: "offline", lastChanged: now }, now), false);
  assert.equal(isFreshConnection({ state: "online", lastChanged: "later" }, now), false);
});

test("cleanup retains only fresh valid sessions", () => {
  const result = pruneStaleConnections({
    keep: fresh,
    expired: { state: "online", lastChanged: now - 100_000 },
    malformed: { state: "offline", lastChanged: now }
  }, now);
  assert.deepEqual(Object.keys(result), ["keep"]);
});

test("does not publish when there are no fresh connections", () => {
  assert.equal(calculatePublicPresence({ settings: { showOnlineStatus: true }, connections: {} }, now), null);
});
