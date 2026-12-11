import test from "node:test";
import assert from "node:assert/strict";
import { CALL_STATES, canTransitionCall, transitionCall, createCallCleanup } from "./state.mjs";

test("defines the explicit local call lifecycle", () => {
  assert.deepEqual(CALL_STATES, ["idle", "ringing", "connecting", "connected", "ending", "ended", "failed"]);
});

test("accepts only supported call state transitions", () => {
  assert.equal(canTransitionCall("ringing", "connecting"), true);
  assert.equal(canTransitionCall("connected", "ending"), true);
  assert.equal(canTransitionCall("connected", "ringing"), false);
  assert.throws(() => transitionCall("connected", "ringing"), /Invalid call transition/);
});

test("preserves state details when moving to connected", () => {
  assert.deepEqual(transitionCall("connecting", "connected", { callId: "call-1" }), {
    state: "connected", callId: "call-1"
  });
});

test("runs cleanup once in reverse registration order and continues after errors", () => {
  const cleanup = createCallCleanup();
  const calls = [];
  cleanup.add(() => calls.push("media"));
  cleanup.add(() => { calls.push("peer"); throw new Error("peer close failed"); });
  cleanup.add(() => calls.push("listener"));
  cleanup.run();
  cleanup.run();
  assert.deepEqual(calls, ["listener", "peer", "media"]);
  assert.equal(cleanup.completed, true);
  assert.equal(cleanup.size, 0);
});

test("immediately runs resources registered after cleanup", () => {
  const cleanup = createCallCleanup();
  cleanup.run();
  let released = false;
  cleanup.add(() => { released = true; });
  assert.equal(released, true);
});
