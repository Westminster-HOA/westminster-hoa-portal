import { logEvent } from "./structured-log.js";

const FLOW_COOKIE = "hoa_directory_auth";
const IDENTITY_COOKIE = "hoa_directory_identity";
const FLOW_MAX_AGE = 600;
const SESSION_MAX_AGE = 15 * 60;

export async function startDirectoryAuth(request, env) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  if (!sameOrigin(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const config = auth0Config(env);
  if (!config.ok) {
    logEvent("error", "directory.auth_unconfigured", {
      service: "portal",
      reason: config.reason
    });
    return new Response("Directory sign-in is temporarily unavailable.", { status: 503 });
  }

  const input = await request.json().catch(() => null);
  const email = String(input?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    return Response.json({ error: "Enter a valid email address." }, { status: 422 });
  }
  if (!await allowEmailStart(request, env, email)) {
    return Response.json(
      { error: "Too many verification attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": "300" } }
    );
  }

  const auth0Response = await fetch(`${config.issuer}passwordless/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: config.clientId,
      client_secret: env.AUTH0_CLIENT_SECRET,
      connection: config.connection,
      email,
      send: "code"
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!auth0Response.ok) {
    logEvent("error", "directory.auth_code_send_failed", {
      service: "portal",
      status: auth0Response.status
    });
    return Response.json(
      { error: "The verification email could not be sent. Please try again." },
      { status: 502 }
    );
  }
  const flow = await seal(
    env.AUTH0_SESSION_SECRET,
    { email, expiresAt: Date.now() + FLOW_MAX_AGE * 1000 }
  );
  return Response.json(
    { sent: true, expiresInSeconds: FLOW_MAX_AGE },
    {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": cookie(FLOW_COOKIE, flow, FLOW_MAX_AGE)
      }
    }
  );
}

export async function verifyDirectoryAuth(request, env) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  if (!sameOrigin(request)) return Response.json({ error: "Invalid origin." }, { status: 403 });
  const config = auth0Config(env);
  if (!config.ok) return new Response("Directory sign-in is temporarily unavailable.", { status: 503 });

  const flow = await unseal(
    env.AUTH0_SESSION_SECRET,
    getCookie(request, FLOW_COOKIE)
  );
  const clearFlow = expiredCookie(FLOW_COOKIE);
  if (!flow || flow.expiresAt <= Date.now()) {
    return Response.json(
      { error: "Verification expired. Request a new email code." },
      { status: 401, headers: { "Set-Cookie": clearFlow } }
    );
  }
  const input = await request.json().catch(() => null);
  const code = String(input?.code || "").trim();
  if (!/^\d{6}$/.test(code)) {
    return Response.json({ error: "Enter the 6-digit email code." }, { status: 422 });
  }

  const tokenResponse = await fetch(`${config.issuer}oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "http://auth0.com/oauth/grant-type/passwordless/otp",
      client_id: config.clientId,
      client_secret: env.AUTH0_CLIENT_SECRET,
      username: flow.email,
      otp: code,
      realm: "email",
      scope: "openid email profile"
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!tokenResponse.ok) {
    return Response.json(
      { error: "The code is invalid or expired. Request a new one and try again." },
      { status: 401 }
    );
  }
  const tokens = await tokenResponse.json();
  const claims = await verifyIdToken(tokens.id_token, config.issuer, config.clientId);
  if (!claims || claims.email_verified !== true ||
    String(claims.email || "").trim().toLowerCase() !== flow.email) {
    return Response.json(
      { error: "Email verification could not be completed." },
      { status: 401, headers: { "Set-Cookie": clearFlow } }
    );
  }

  const identity = await seal(
    env.AUTH0_SESSION_SECRET,
    {
      email: String(claims.email).trim().toLowerCase(),
      subject: String(claims.sub),
      expiresAt: Date.now() + SESSION_MAX_AGE * 1000
    }
  );
  const headers = new Headers({ "Cache-Control": "no-store" });
  headers.append("Set-Cookie", clearFlow);
  headers.append("Set-Cookie", cookie(IDENTITY_COOKIE, identity, SESSION_MAX_AGE));
  return Response.json({ verified: true }, { headers });
}

export async function directoryIdentity(request, env) {
  if (!env.AUTH0_SESSION_SECRET) return null;
  const identity = await unseal(env.AUTH0_SESSION_SECRET, getCookie(request, IDENTITY_COOKIE));
  return identity?.expiresAt > Date.now() && identity.email ? identity : null;
}

export async function logoutDirectoryAuth(request, env) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const headers = new Headers({ "Cache-Control": "no-store" });
  headers.append("Set-Cookie", expiredCookie(IDENTITY_COOKIE));
  headers.append("Set-Cookie", expiredCookie(FLOW_COOKIE));
  headers.set("Location", `${new URL(request.url).origin}/directory/`);
  return new Response(null, { status: 303, headers });
}

function auth0Config(env) {
  if (!env.AUTH0_DOMAIN || !env.AUTH0_CLIENT_ID || !env.AUTH0_CLIENT_SECRET ||
    !env.AUTH0_SESSION_SECRET) {
    return { ok: false, reason: "missing configuration" };
  }
  const issuer = env.AUTH0_DOMAIN.startsWith("http")
    ? `${new URL(env.AUTH0_DOMAIN).origin}/`
    : `https://${env.AUTH0_DOMAIN.replace(/\/+$/, "")}/`;
  return {
    ok: true,
    issuer,
    clientId: env.AUTH0_CLIENT_ID,
    connection: env.AUTH0_CONNECTION || "email"
  };
}

async function verifyIdToken(token, issuer, audience) {
  const [encodedHeader, encodedPayload, encodedSignature] = String(token || "").split(".");
  if (!encodedHeader || !encodedPayload || !encodedSignature) return null;
  try {
    const header = JSON.parse(base64UrlDecode(encodedHeader));
    const claims = JSON.parse(base64UrlDecode(encodedPayload));
    if (header.alg !== "RS256" || claims.iss !== issuer ||
      (claims.aud !== audience && !claims.aud?.includes?.(audience)) ||
      Number(claims.exp) * 1000 <= Date.now() ||
      Number(claims.nbf || 0) * 1000 > Date.now()) {
      return null;
    }
    const jwksResponse = await fetch(`${issuer}.well-known/jwks.json`, {
      signal: AbortSignal.timeout(10_000)
    });
    if (!jwksResponse.ok) return null;
    const key = (await jwksResponse.json()).keys?.find(item => item.kid === header.kid);
    if (!key) return null;
    const publicKey = await crypto.subtle.importKey(
      "jwk", key, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      base64UrlBytes(encodedSignature),
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
    );
    return valid ? claims : null;
  } catch (error) {
    logEvent("warn", "directory.auth_token_invalid", { service: "portal", error });
    return null;
  }
}

async function seal(secret, value) {
  const payload = base64UrlEncode(JSON.stringify(value));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(payload)
  );
  return `${base64UrlBytesToString(iv)}.${base64UrlBytesToString(new Uint8Array(encrypted))}`;
}

async function unseal(secret, value) {
  if (!secret || !value) return null;
  const [encodedIv, encrypted] = value.split(".");
  if (!encodedIv || !encrypted) return null;
  try {
    const key = await encryptionKey(secret);
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlBytes(encodedIv) },
      key,
      base64UrlBytes(encrypted)
    );
    const payload = new TextDecoder().decode(decrypted);
    return JSON.parse(base64UrlDecode(payload));
  } catch {
    return null;
  }
}

async function encryptionKey(secret) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}

async function allowEmailStart(request, env, email) {
  if (!env.RATE_LIMITER) return false;
  const client = request.headers.get("CF-Connecting-IP") || "unknown";
  const emailDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  const clientDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(client));
  const emailHash = base64UrlBytesToString(new Uint8Array(emailDigest)).slice(0, 20);
  const clientHash = base64UrlBytesToString(new Uint8Array(clientDigest)).slice(0, 20);
  const now = Date.now();
  const minute = new Date(now).toISOString().slice(0, 16);
  const response = await env.RATE_LIMITER.getByName("directory-email").fetch(
    "https://rate-limiter.internal/reserve",
    {
      method: "POST",
      body: JSON.stringify({
        now,
        entries: [
          { key: `directory-email:${emailHash}`, window: minute, limit: 3, expiresAt: now + 600_000 },
          { key: `directory-client:${clientHash}`, window: minute, limit: 10, expiresAt: now + 600_000 }
        ]
      })
    }
  );
  if (!response.ok) throw new Error(`Directory email rate limiter failed: ${response.status}`);
  return (await response.json()).allowed === true;
}

function getCookie(request, name) {
  return request.headers.get("Cookie")?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1] || "";
}

function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function expiredCookie(name) {
  return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function methodNotAllowed(method) {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: method } });
}

function timingSafeEqual(left, right) {
  const a = new TextEncoder().encode(String(left || ""));
  const b = new TextEncoder().encode(String(right || ""));
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index++) mismatch |= a[index] ^ b[index];
  return mismatch === 0;
}

function base64UrlEncode(value) {
  return btoa(unescape(encodeURIComponent(value)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return decodeURIComponent(escape(atob(padded)));
}

function base64UrlBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

function base64UrlBytesToString(value) {
  return btoa(String.fromCharCode(...value))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
