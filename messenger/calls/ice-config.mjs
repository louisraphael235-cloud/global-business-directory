const DEFAULT_STUN = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];

function hasTurnRelay(servers) {
  return servers.some(server => {
    const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
    return urls.some(url => typeof url === "string" && /^turns?:/i.test(url));
  });
}

function validIceServers(servers) {
  return Array.isArray(servers) && servers.length > 0 &&
    servers.every(server => {
      if (!server || typeof server !== "object") return false;
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
      return urls.length > 0 && urls.every(url => typeof url === "string" && /^(stun|turn|turns):/i.test(url));
    });
}

/**
 * Requests short-lived TURN credentials from the authenticated GBD Worker.
 * If that endpoint is not deployed yet, calls safely fall back to public STUN.
 */
export async function getCallRtcConfig({
  idToken,
  endpoint,
  fetchImpl = globalThis.fetch,
  fallbackIceServers = DEFAULT_STUN,
  timeoutMs = 5000,
  onWarning = () => {}
} = {}) {
  if (!validIceServers(fallbackIceServers)) throw new TypeError("Fallback ICE server configuration is invalid.");
  if (!idToken || !endpoint || typeof fetchImpl !== "function") {
    onWarning(new Error("Protected TURN credentials are not configured; using STUN fallback."));
    return { iceServers: fallbackIceServers };
  }

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  let timeout;
  try {
    if (controller) timeout = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetchImpl(endpoint, {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}`, Accept: "application/json" },
      cache: "no-store",
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!response.ok) throw new Error(`Protected TURN endpoint returned HTTP ${response.status}.`);
    const body = await response.json();
    if (!validIceServers(body?.iceServers) || !hasTurnRelay(body.iceServers)) {
      throw new Error("Protected TURN endpoint did not return valid TURN relay servers.");
    }
    return { iceServers: body.iceServers };
  } catch (error) {
    onWarning(error);
    return { iceServers: fallbackIceServers };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
