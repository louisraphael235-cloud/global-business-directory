import test from "node:test";
import assert from "node:assert/strict";
import { affectedPeers } from "../src/block-trigger-policy.js";

test("affectedPeers returns only added or removed peers", () => {
  assert.deepEqual(affectedPeers(["A", "B"], ["B", "C"]), ["A", "C"]);
});

test("affectedPeers deduplicates and ignores malformed entries", () => {
  assert.deepEqual(affectedPeers(["A", "A", null], ["A", "B", "B"]), ["B"]);
});

test("affectedPeers treats malformed lists as empty", () => {
  assert.deepEqual(affectedPeers(null, ["A"]), ["A"]);
  assert.deepEqual(affectedPeers(["A"], undefined), ["A"]);
});

test("affectedPeers returns no work when membership is unchanged", () => {
  assert.deepEqual(affectedPeers(["A", "B"], ["B", "A"]), []);
});
