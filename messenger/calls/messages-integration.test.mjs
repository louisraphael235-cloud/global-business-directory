import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("Messages page module parses and uses the call-session controller", () => {
  const html = readFileSync(new URL("../../messages.html", import.meta.url), "utf8");
  const match = html.match(/<script\s+type="module">([\s\S]*?)<\/script>/i);
  assert.ok(match, "Messages page inline module script must exist");

  const folder = mkdtempSync(join(tmpdir(), "gbd-messages-check-"));
  const file = join(folder, "messages-page.mjs");
  try {
    writeFileSync(file, match[1], "utf8");
    const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout || "Messages module syntax check failed");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }

  assert.match(match[1], /createCallRepository/);
  assert.match(match[1], /createCallSession/);
  assert.match(match[1], /getCallRtcConfig/);
  assert.match(match[1], /turn-credentials/);
  assert.match(match[1], /await createUiCallSession\(\)/);
  assert.match(match[1], /session\.startOutgoing/);
  assert.match(match[1], /session\.answerIncoming/);
  assert.match(match[1], /callSession\.end/);
});

test("Messages page no longer embeds the obsolete Metered TURN API credential", () => {
  const html = readFileSync(new URL("../../messages.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /metered\.live\/api\/v1\/turn\/credentials/i);
  assert.doesNotMatch(html, /apiKey=[a-f0-9]{24,}/i);
  assert.doesNotMatch(html, /setupPeerConnection\(/);
  assert.match(html, /createCallSession/);
});
