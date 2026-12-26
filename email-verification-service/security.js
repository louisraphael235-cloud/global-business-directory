const encoder = new TextEncoder();

export function generateSixDigitCode(cryptoImpl = globalThis.crypto) {
  const bytes = new Uint32Array(1);
  // Rejection sampling avoids modulo bias while retaining six-digit output.
  const limit = Math.floor(0x100000000 / 900000) * 900000;
  let value;
  do {
    cryptoImpl.getRandomValues(bytes);
    value = bytes[0];
  } while (value >= limit);
  return String(100000 + (value % 900000)).padStart(6, "0");
}

export function generateSalt(cryptoImpl = globalThis.crypto) {
  const bytes = new Uint8Array(16);
  cryptoImpl.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashOtp(salt, code, cryptoImpl = globalThis.crypto) {
  const digest = await cryptoImpl.subtle.digest(
    "SHA-256",
    encoder.encode(`${salt}:${code}`)
  );
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export function isSixDigitCode(value) {
  return typeof value === "string" && /^\d{6}$/.test(value);
}

export function allowedReviewOrigin(origin) {
  if (typeof origin !== "string") return false;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" &&
      (url.hostname === "gbd-rebuild-preview.pages.dev" ||
       url.hostname.endsWith(".gbd-rebuild-preview.pages.dev"));
  } catch {
    return false;
  }
}
