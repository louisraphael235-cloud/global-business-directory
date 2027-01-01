import test from "node:test";
import assert from "node:assert/strict";
import { isMissingReadAt, parseArgs } from "../scripts/backfill-notification-read-at.js";

test("detects only documents with no readAt property", () => {
  assert.equal(isMissingReadAt({ recipientUid: "u1" }), true);
  assert.equal(isMissingReadAt({ readAt: null }), false);
  assert.equal(isMissingReadAt({ readAt: "existing timestamp" }), false);
  assert.equal(isMissingReadAt(null), false);
});

test("defaults to dry-run and requires explicit review project selection", () => {
  assert.deepEqual(parseArgs(["--project=gbd-rebuild"]), {
    projectId: "gbd-rebuild",
    apply: false
  });
  assert.deepEqual(parseArgs(["--project=gbd-rebuild", "--apply"]), {
    projectId: "gbd-rebuild",
    apply: true
  });
  assert.throws(() => parseArgs(["--project=global-business-director-7b2ee"]), /Unsupported project/);
  assert.throws(() => parseArgs(["--force"]), /Unsupported argument/);
  assert.throws(() => parseArgs(["--project=gbd-rebuild", "--project=gbd-rebuild"]), /only once/i);
  assert.throws(() => parseArgs([]), /Unsupported project/);
});
