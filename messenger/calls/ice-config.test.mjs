import test from "node:test";
import assert from "node:assert/strict";
import { getCallRtcConfig } from "./ice-config.mjs";

const fallback = [{ urls: "stun:stun.l.google.com:19302" }];
const relay = [{ urls: "turn:relay.example.test:3478", username: "short-user", credential: "short-pass" }];

test("requests protected ICE servers with the Firebase bearer token", async () => {
  let request;
  const config = await getCallRtcConfig({
    idToken: "firebase-id-token",
    endpoint: "https://worker.example.test/turn-credentials",
    fallbackIceServers: fallback,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ iceServers: relay }) };
    }
  });
  assert.equal(request.url, "https://worker.example.test/turn-credentials");
  assert.equal(request.options.headers.Authorization, "Bearer firebase-id-token");
  assert.deepEqual(config, { iceServers: relay });
});

test("falls back to STUN while the protected Worker endpoint is not deployed", async () => {
  const warnings = [];
  const config = await getCallRtcConfig({
    idToken: "token", endpoint: "https://worker.example.test/turn-credentials",
    fallbackIceServers: fallback,
    fetchImpl: async () => ({ ok: false, status: 404 }),
    onWarning: error => warnings.push(error)
  });
  assert.deepEqual(config, { iceServers: fallback });
  assert.equal(warnings.length, 1);
});

test("rejects a response that contains no TURN relay", async () => {
  const config = await getCallRtcConfig({
    idToken: "token", endpoint: "https://worker.example.test/turn-credentials",
    fallbackIceServers: fallback,
    fetchImpl: async () => ({ ok: true, json: async () => ({ iceServers: fallback }) })
  });
  assert.deepEqual(config, { iceServers: fallback });
});

test("never sends credentials without a Firebase ID token", async () => {
  let called = false;
  const config = await getCallRtcConfig({
    endpoint: "https://worker.example.test/turn-credentials",
    fallbackIceServers: fallback,
    fetchImpl: async () => { called = true; throw new Error("should not run"); }
  });
  assert.equal(called, false);
  assert.deepEqual(config, { iceServers: fallback });
});
