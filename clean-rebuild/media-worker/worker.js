const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const AUDIO_TYPES = new Set(["audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/aac"]);

function response(data, status = 200, origin = "") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": origin,
      "vary": "Origin"
    }
  });
}

function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.APP_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : "";
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function verifyFirebaseToken(token, projectId) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid sign-in token");
  const header = decodeJsonPart(parts[0]);
  const claims = decodeJsonPart(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("Unsupported sign-in token");
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}` ||
      !claims.sub || claims.sub.length > 128 || !claims.exp || claims.exp <= now ||
      !claims.iat || claims.iat > now + 300) {
    throw new Error("Sign-in token is expired or for another project");
  }
  const jwksResponse = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if (!jwksResponse.ok) throw new Error("Could not verify sign-in token");
  const jwks = await jwksResponse.json();
  const jwk = jwks.keys?.find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new Error("Unknown sign-in key");
  const publicKey = await crypto.subtle.importKey("jwk", jwk, {
    name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"
  }, false, ["verify"]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    decodeBase64Url(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  if (!valid) throw new Error("Invalid sign-in token");
  return claims.sub;
}

async function cloudinarySignature(params, secret) {
  const canonical = Object.keys(params).sort().map(key => `${key}=${params[key]}`).join("&");
  const bytes = new TextEncoder().encode(canonical + secret);
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

function corsHeaders(origin) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request, env);
    if (!origin) return response({ error: "Origin not allowed" }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== "POST" || new URL(request.url).pathname !== "/upload") {
      return response({ error: "Not found" }, 404, origin);
    }

    try {
      const authHeader = request.headers.get("Authorization") || "";
      if (!authHeader.startsWith("Bearer ")) return response({ error: "Sign in is required" }, 401, origin);
      const idToken = authHeader.slice(7);
      const projectId = env.FIREBASE_PROJECT_ID || "gbd-rebuild";
      const uid = await verifyFirebaseToken(idToken, projectId);

      // Check the caller own suspension record using their Firebase ID token.
      // Firestore rules allow owners to read accountControls/{uid}; fail closed
      // on unexpected API errors so a suspended account cannot bypass the app.
      const controlUrl = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId) + "/databases/(default)/documents/accountControls/" + encodeURIComponent(uid) + "?key=" + encodeURIComponent(env.FIREBASE_API_KEY || "");
      const controlResponse = await fetch(controlUrl, { headers: { Authorization: "Bearer " + idToken } });
      if (controlResponse.status === 200) {
        const control = await controlResponse.json();
        if (control.fields?.status?.stringValue === "disabled") {
          return response({ error: "This account is suspended. Media uploads are disabled." }, 403, origin);
        }
      } else if (controlResponse.status !== 404) {
        return response({ error: "Account access could not be verified. Please try again." }, 503, origin);
      }

      const declaredLength = Number(request.headers.get("Content-Length") || 0);
      if (declaredLength > MAX_AUDIO_BYTES + 512 * 1024) {
        return response({ error: "File is too large" }, 413, origin);
      }
      const incoming = await request.formData();
      const file = incoming.get("file");
      const kind = incoming.get("kind");
      if (!(file instanceof File) || !["image", "audio"].includes(kind)) {
        return response({ error: "Choose a supported image or voice recording" }, 400, origin);
      }

      const isImage = kind === "image";
      const permittedTypes = isImage ? IMAGE_TYPES : AUDIO_TYPES;
      const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
      if (!permittedTypes.has(file.type) || file.size < 1 || file.size > maxBytes) {
        return response({ error: isImage ? "Images must be JPG, PNG or WebP and no larger than 8 MB" : "Voice notes must be a supported audio format and no larger than 10 MB" }, 413, origin);
      }

      const preset = isImage ? env.CLOUDINARY_IMAGE_PRESET : env.CLOUDINARY_AUDIO_PRESET;
      if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET || !preset) {
        return response({ error: "Media uploads are not configured yet" }, 503, origin);
      }

      const timestamp = String(Math.floor(Date.now() / 1000));
      const publicId = `gbd/users/${uid}/${crypto.randomUUID()}`;
      const params = { public_id: publicId, timestamp, upload_preset: preset };
      const signature = await cloudinarySignature(params, env.CLOUDINARY_API_SECRET);
      const payload = new FormData();
      payload.set("file", file, file.name || (isImage ? "image" : "voice-note"));
      payload.set("api_key", env.CLOUDINARY_API_KEY);
      payload.set("timestamp", timestamp);
      payload.set("public_id", publicId);
      payload.set("upload_preset", preset);
      payload.set("signature", signature);

      const resourceType = isImage ? "image" : "video";
      const cloudinaryResponse = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.CLOUDINARY_CLOUD_NAME)}/${resourceType}/upload`,
        { method: "POST", body: payload }
      );
      const result = await cloudinaryResponse.json();
      if (!cloudinaryResponse.ok) {
        return response({ error: "The media provider rejected this upload. Please try again." }, 502, origin);
      }
      return response({
        secureUrl: result.secure_url,
        publicId: result.public_id,
        bytes: result.bytes,
        format: result.format,
        resourceType: result.resource_type,
        duration: result.duration || null
      }, 200, origin);
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : "Upload failed" }, 400, origin);
    }
  }
};
