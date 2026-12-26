import test from "node:test";
import assert from "node:assert/strict";
import { OtpChallenge, IpRateLimit } from "./worker.js";

function makeState() {
  const values = new Map();
  const storage = {
    async get(key) { return values.get(key); },
    async put(key, value) { values.set(key, structuredClone(value)); },
    async delete(key) { return values.delete(key); },
    async transaction(callback) {
      const snapshot = new Map(values);
      const tx = {
        get: async key => snapshot.get(key),
        put: async (key, value) => snapshot.set(key, structuredClone(value)),
        delete: async key => snapshot.delete(key)
      };
      const result = await callback(tx);
      values.clear();
      for (const [key, value] of snapshot) values.set(key, value);
      return result;
    }
  };
  return { storage, values };
}

async function issue(challenge, code = "123456", now = Date.now()) {
  return challenge.fetch(new Request("https://otp-state/issue", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      salt: "a".repeat(32),
      code,
      now,
      expiresAt: now + 600000,
      resendAfter: now + 60000
    })
  }));
}

async function verify(challenge, code, now = Date.now()) {
  return challenge.fetch(new Request("https://otp-state/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, now })
  }));
}

test("challenge stores only a hash and verifies once", async () => {
  const state = makeState();
  const challenge = new OtpChallenge(state);
  assert.equal((await issue(challenge)).status, 200);
  const stored = state.values.get("challenge");
  assert.ok(stored.codeHash);
  assert.equal("code" in stored, false);
  assert.equal((await verify(challenge, "123456")).status, 200);
  assert.equal((await verify(challenge, "123456")).status, 404);
});

test("challenge enforces the resend cooldown", async () => {
  const challenge = new OtpChallenge(makeState());
  const now = Date.now();
  assert.equal((await issue(challenge, "123456", now)).status, 200);
  assert.equal((await issue(challenge, "654321", now + 30000)).status, 429);
  assert.equal((await issue(challenge, "654321", now + 60001)).status, 200);
});

test("challenge expires after ten minutes", async () => {
  const challenge = new OtpChallenge(makeState());
  const now = Date.now();
  await issue(challenge, "123456", now);
  const result = await verify(challenge, "123456", now + 600001);
  assert.equal(result.status, 410);
});

test("challenge is removed after five incorrect attempts", async () => {
  const state = makeState();
  const challenge = new OtpChallenge(state);
  await issue(challenge);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    assert.equal((await verify(challenge, "000000")).status, 400);
  }
  assert.equal((await verify(challenge, "000000")).status, 429);
  assert.equal(state.values.has("challenge"), false);
});

test("IP rate limiter allows eight sends and blocks the ninth", async () => {
  const limiter = new IpRateLimit(makeState());
  for (let attempt = 0; attempt < 8; attempt += 1) {
    assert.equal((await limiter.fetch(new Request("https://ip-limit/consume", { method: "POST" }))).status, 200);
  }
  assert.equal((await limiter.fetch(new Request("https://ip-limit/consume", { method: "POST" }))).status, 429);
});
