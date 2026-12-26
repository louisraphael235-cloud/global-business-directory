import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const html = readFileSync(new URL("../account.html", import.meta.url), "utf8");

test("account page email verification module has valid JavaScript syntax", () => {
  const start = html.indexOf('<script type="module">');
  const end = html.indexOf("</script>", start);
  assert.ok(start >= 0 && end > start, "account page module script exists");
  const script = html.slice(start + '<script type="module">'.length, end);
  const checked = spawnSync(process.execPath, ["--check", "--input-type=module"], {
    input: script,
    encoding: "utf8"
  });
  assert.equal(checked.status, 0, checked.stderr || checked.stdout);
});

test("account page includes the six-digit email verification controls", () => {
  for (const id of [
    "emailVerificationPanel",
    "emailVerificationCode",
    "verifyEmailCodeButton",
    "resendEmailCodeButton",
    "changeEmailButton"
  ]) {
    assert.ok(html.includes('id="' + id + '"'), "missing " + id);
  }
  assert.ok(html.includes('emailVerificationRequest("/v1/send"'));
  assert.ok(html.includes('emailVerificationRequest("/v1/verify"'));
});

test("email code flow remains separate from Google and phone sign-in", () => {
  assert.ok(html.includes('googleButton.addEventListener("click"'));
  assert.ok(html.includes('verifyPhoneCode.addEventListener("click"'));
  assert.ok(html.includes('beginEmailCodeVerification(credential.user)'));
});
