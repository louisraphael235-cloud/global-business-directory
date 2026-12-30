import test from "node:test";
import assert from "node:assert/strict";
import { presenceVisibilityChanged } from "../src/presence-preference-policy.js";

test("opt-out from the default-visible state triggers reconciliation", () => {
  assert.equal(presenceVisibilityChanged(null, { showOnlineStatus: false }), true);
});

test("opt-in from hidden state triggers reconciliation", () => {
  assert.equal(presenceVisibilityChanged({ showOnlineStatus: false }, { showOnlineStatus: true }), true);
});

test("removing an explicit opt-out restores the default-visible state", () => {
  assert.equal(presenceVisibilityChanged({ showOnlineStatus: false }, null), true);
});

test("missing settings on both sides remain default-visible without reconciliation", () => {
  assert.equal(presenceVisibilityChanged(null, undefined), false);
});

test("unrelated setting changes do not trigger presence reconciliation", () => {
  assert.equal(presenceVisibilityChanged(
    { showOnlineStatus: true, theme: "dark" },
    { showOnlineStatus: true, theme: "light" }
  ), false);
});

test("repeated opt-out values do not trigger redundant reconciliation", () => {
  assert.equal(presenceVisibilityChanged(
    { showOnlineStatus: false },
    { showOnlineStatus: false }
  ), false);
});
