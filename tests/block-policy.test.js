import test from "node:test";
import assert from "node:assert/strict";
import { canonicalPair, isPairBlocked, buildBlockPairState } from "../functions/src/block-policy.js";

test("canonicalPair is stable regardless of argument order", () => {
  assert.deepEqual(canonicalPair("user-b", "user-a"), {
    pairId: "6_user-a6_user-b",
    memberA: "user-a",
    memberB: "user-b"
  });
  assert.deepEqual(canonicalPair("user-a", "user-b"), canonicalPair("user-b", "user-a"));
  assert.notEqual(canonicalPair("a", "b__c").pairId, canonicalPair("a__b", "c").pairId);
});

test("canonicalPair rejects empty, oversized, and identical UIDs", () => {
  assert.throws(() => canonicalPair("", "user-b"), TypeError);
  assert.throws(() => canonicalPair("x".repeat(129), "user-b"), TypeError);
  assert.throws(() => canonicalPair("same", "same"), TypeError);
});

test("either user's block list blocks the pair in both directions", () => {
  assert.equal(isPairBlocked("A", ["B"], "B", []), true);
  assert.equal(isPairBlocked("A", [], "B", ["A"]), true);
  assert.equal(isPairBlocked("B", ["A"], "A", []), true);
  assert.equal(isPairBlocked("A", [], "B", []), false);
});

test("malformed block-list values fail safely as empty lists", () => {
  assert.equal(isPairBlocked("A", null, "B", undefined), false);
  assert.equal(isPairBlocked("A", "B", "B", {}), false);
});

test("pair state records both blockers and keeps pair identity canonical", () => {
  const now = new Date("2026-12-29T12:00:00.000Z");
  assert.deepEqual(
    buildBlockPairState("B", ["A"], "A", ["B"], now),
    {
      pairId: "1_A1_B",
      memberA: "A",
      memberB: "B",
      blocked: true,
      blockedBy: ["B", "A"],
      updatedAt: now,
      schemaVersion: 1
    }
  );
});

test("unblocking one direction does not unblock the pair if the other direction remains", () => {
  const now = new Date("2026-12-29T12:00:00.000Z");
  const state = buildBlockPairState("A", [], "B", ["A"], now);
  assert.equal(state.blocked, true);
  assert.deepEqual(state.blockedBy, ["B"]);
});

test("pair becomes unblocked only when both current lists no longer contain the other UID", () => {
  const now = new Date("2026-12-29T12:00:00.000Z");
  const state = buildBlockPairState("A", [], "B", [], now);
  assert.equal(state.blocked, false);
  assert.deepEqual(state.blockedBy, []);
});

test("pair state rejects invalid timestamps", () => {
  assert.throws(() => buildBlockPairState("A", [], "B", [], "not-a-date"), TypeError);
});
