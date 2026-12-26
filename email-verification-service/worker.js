import {
  allowedReviewOrigin,
  generateSalt,
  generateSixDigitCode,
  hashOtp,
  isSixDigitCode,
  constantTimeEqual
} from "./security.js";

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_SENDS = 8;
const MAX_BODY_BYTES = 4096;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  if (!allowedReviewOrigin(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-max-age": "600",
    "vary": "Origin"
  };
}

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function readJson(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) throw new Error("Request is too large.");
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new Error("Request is too large.");
  try { return JSON.parse(text || "{}"); } catch { throw new Error("Invalid JSON request."); }
}

async function authenticateFirebase(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return { error: json({ error: "Sign in again to continue." }, 401) };

  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_WEB_API_KEY)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken: match[1] })
    }
  );
  if (!response.ok) return { error: json({ error: "Your sign-in session is no longer valid. Sign in again." }, 401) };
  const payload = await response.json();
  const user = payload.users?.[0];
  if (!user?.localId || !user.email) return { error: json({ error: "A verified email account could not be found." }, 401) };
  return { user };
}

async function sendVerificationEmail(env, email, code) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) {
    throw new Error("Email delivery is not configured yet.");
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "authorization": `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      from: env.RESEND_FROM,
      to: [email],
      subject: "Your GBD verification code",
      text: `Your Global Business Directory verification code is ${code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
      html: `<div style="font-family:Arial,sans-serif;color:#21143D;max-width:520px;margin:auto;padding:24px"><h2>Verify your GBD email</h2><p>Enter this six-digit code on Global Business Directory:</p><div style="font-size:32px;font-weight:700;letter-spacing:8px;padding:18px;background:#F4F0FA;border-radius:12px;text-align:center">${code}</div><p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p><p>Global Business Directory<br>Find What Matters. Connect Without Borders.</p></div>`
    })
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Email provider rejected the message (${response.status}): ${detail.slice(0, 240)}`);
  }
}

async function rateLimitIp(env, ip) {
  const id = env.IP_LIMITS.idFromName(await sha256Hex(ip));
  const stub = env.IP_LIMITS.get(id);
  return stub.fetch("https://ip-limit/consume", { method: "POST" });
}

async function challengeRequest(env, uid, action, payload = {}) {
  const id = env.OTP_CHALLENGES.idFromName(await sha256Hex(uid));
  const stub = env.OTP_CHALLENGES.get(id);
  return stub.fetch(`https://otp-state/${action}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
}

async function handleSend(request, env) {
  const auth = await authenticateFirebase(request, env);
  if (auth.error) return auth.error;
  const { user } = auth;
  if (user.emailVerified) return json({ error: "This email address is already verified." }, 409);

  const limit = await rateLimitIp(env, clientIp(request));
  if (limit.status === 429) return json({ error: "Too many verification requests. Please try again later." }, 429);

  const code = generateSixDigitCode();
  const salt = generateSalt();
  const issued = await challengeRequest(env, user.localId, "issue", {
    salt,
    code,
    now: Date.now(),
    expiresAt: Date.now() + CODE_TTL_MS,
    resendAfter: Date.now() + RESEND_COOLDOWN_MS
  });
  const issueResult = await issued.json();
  if (!issued.ok) return json({ error: issueResult.error || "Please wait before requesting another code." }, issued.status);

  try {
    await sendVerificationEmail(env, user.email, code);
  } catch (error) {
    await challengeRequest(env, user.localId, "clear");
    return json({ error: "We could not send the email right now. Please try again shortly." }, 502);
  }
  return json({ sent: true, expiresInSeconds: 600, resendAfterSeconds: 60 });
}

async function handleVerify(request, env) {
  const auth = await authenticateFirebase(request, env);
  if (auth.error) return auth.error;
  const { user } = auth;
  let body;
  try { body = await readJson(request); }
  catch (error) { return json({ error: error.message || "Invalid request." }, 400); }
  if (!isSixDigitCode(body.code)) return json({ error: "Enter the six-digit code from your email." }, 400);

  if (!env.GOOGLE_AUTH?.fetch) {
    return json({ error: "The secure verification service is awaiting its Google connection. Please try again after setup is complete." }, 503);
  }

  const checked = await challengeRequest(env, user.localId, "verify", { code: body.code, now: Date.now() });
  const result = await checked.json();
  if (!checked.ok) return json({ error: result.error || "That code could not be verified." }, checked.status);

  const update = await env.GOOGLE_AUTH.fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(env.FIREBASE_PROJECT_ID)}/accounts:update`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ localId: user.localId, emailVerified: true, returnSecureToken: false })
    }
  );
  if (!update.ok) {
    return json({ error: "The code was accepted, but GBD could not complete verification. Please request a new code and try again." }, 503);
  }
  return json({ verified: true });
}

export class OtpChallenge {
  constructor(state) { this.state = state; }

  async fetch(request) {
    const action = new URL(request.url).pathname.replace(/^\//, "");
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    const now = Number(body.now || Date.now());

    if (action === "issue") {
      const result = await this.state.storage.transaction(async txn => {
        const current = await txn.get("challenge");
        if (current && now < current.resendAfter) {
          return { status: 429, error: "Please wait 60 seconds before requesting another code." };
        }
        const salt = String(body.salt || "");
        const code = String(body.code || "");
        if (!/^[a-f0-9]{32}$/.test(salt) || !isSixDigitCode(code)) {
          return { status: 400, error: "Invalid challenge." };
        }
        const codeHash = await hashOtp(salt, code);
        await txn.put("challenge", {
          salt,
          codeHash,
          expiresAt: Number(body.expiresAt),
          resendAfter: Number(body.resendAfter),
          attempts: 0
        });
        return { status: 200, ok: true };
      });
      return json(result.status === 200 ? { issued: true } : { error: result.error }, result.status);
    }

    if (action === "verify") {
      const result = await this.state.storage.transaction(async txn => {
        const current = await txn.get("challenge");
        if (!current) return { status: 404, error: "No active code. Request a new verification code." };
        if (now > current.expiresAt) {
          await txn.delete("challenge");
          return { status: 410, error: "That code has expired. Request a new one." };
        }
        if (current.attempts >= MAX_ATTEMPTS) {
          await txn.delete("challenge");
          return { status: 429, error: "Too many incorrect attempts. Request a new code." };
        }
        const suppliedHash = await hashOtp(current.salt, String(body.code || ""));
        if (!constantTimeEqual(suppliedHash, current.codeHash)) {
          current.attempts += 1;
          if (current.attempts >= MAX_ATTEMPTS) {
            await txn.delete("challenge");
            return { status: 429, error: "Too many incorrect attempts. Request a new code." };
          }
          await txn.put("challenge", current);
          return { status: 400, error: "That code is incorrect. Please try again." };
        }
        await txn.delete("challenge");
        return { status: 200, verified: true };
      });
      return json(result.status === 200 ? { verified: true } : { error: result.error }, result.status);
    }

    if (action === "clear") {
      await this.state.storage.delete("challenge");
      return json({ cleared: true });
    }
    return json({ error: "Not found." }, 404);
  }
}

export class IpRateLimit {
  constructor(state) { this.state = state; }

  async fetch(request) {
    if (new URL(request.url).pathname !== "/consume") return json({ error: "Not found." }, 404);
    const now = Date.now();
    const result = await this.state.storage.transaction(async txn => {
      let bucket = await txn.get("bucket");
      if (!bucket || now - bucket.startedAt >= IP_WINDOW_MS) {
        bucket = { startedAt: now, count: 0 };
      }
      if (bucket.count >= IP_MAX_SENDS) return { limited: true };
      bucket.count += 1;
      await txn.put("bucket", bucket);
      return { limited: false };
    });
    return result.limited ? json({ error: "Rate limit exceeded." }, 429) : json({ allowed: true });
  }
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request);
    if (request.method === "OPTIONS") {
      if (!Object.keys(cors).length) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: cors });
    }
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "gbd-email-verification-review" }, 200, cors);
    }
    if (!Object.keys(cors).length) return json({ error: "Origin not allowed." }, 403);
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, cors);

    try {
      if (url.pathname === "/v1/send") return await handleSend(request, env).then(r => {
        const headers = new Headers(r.headers);
        for (const [key, value] of Object.entries(cors)) headers.set(key, value);
        return new Response(r.body, { status: r.status, headers });
      });
      if (url.pathname === "/v1/verify") return await handleVerify(request, env).then(r => {
        const headers = new Headers(r.headers);
        for (const [key, value] of Object.entries(cors)) headers.set(key, value);
        return new Response(r.body, { status: r.status, headers });
      });
      return json({ error: "Not found." }, 404, cors);
    } catch (error) {
      return json({ error: "The verification service encountered an unexpected error." }, 500, cors);
    }
  }
};
