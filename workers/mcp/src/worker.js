import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { notFoundResponse } from "../../../src/not-found.js";

const PORTAL_ORIGIN = "https://westminsterhoa.com";
const DATA_ROOM_ORIGIN = "https://data.westminsterhoa.com";
const EVENTS_ORIGIN = "https://events.westminsterhoa.com";
const WEATHER_ORIGIN = "https://weather.westminsterhoa.com";
let cachedDataRoomDocuments;
let cachedDataRoomDocumentsAt = 0;
const chunkCache = new Map();

function createServer(env) {
  const server = new McpServer({
    name: "Westminster HOA Public Data",
    version: "1.0.0"
  });

  server.registerTool("search_hoa", {
    description: "Search approved public HOA pages and Data Room documents.",
    inputSchema: z.object({ query: z.string().min(2).max(300), limit: z.number().int().min(1).max(20).optional() })
  }, async ({ query, limit = 10 }) => {
    const cacheKey = `mcp-search:${await stableHash(query)}:${limit}`;
    const cached = await env.OAUTH_CODES.get(cacheKey);
    if (cached) return JSON.parse(cached);
    const payload = await checkedJson(await env.RETRIEVAL.fetch(new Request(
      "https://retrieval.internal/search",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, limit, profile: "mcp" })
      }
    )));
    const response = textResult(payload);
    await env.OAUTH_CODES.put(cacheKey, JSON.stringify(response), { expirationTtl: 300 });
    return response;
  });

  server.registerTool("get_public_document", {
    description: "Read an approved public text document from the Data Room index.",
    inputSchema: z.object({ url: z.string().url() })
  }, async ({ url }) => {
    const allowedOrigin = new URL(env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN).origin;
    if (new URL(url).origin !== allowedOrigin) throw new Error("Document URL is outside the public HOA Data Room.");
    const document = (await getDataRoomDocuments(env)).documents.find(item => item.url === url);
    if (document) {
      const indexed = await Promise.all(document.chunks.map(id => getSearchChunk(env, id)));
      if (indexed.every(Boolean) && indexed.some(file => file.text)) {
      return textResult({
        url,
        title: document.title,
        extractionMethod: indexed[0].method || "text-index",
        chunks: indexed.length,
        text: indexed.map(file => file.text).join("\n\n")
      });
      }
    }
    const response = await env.DATA_ROOM.fetch(new Request(url));
    if (!response.ok) throw new Error(`Document request failed: ${response.status}`);
    const contentType = response.headers.get("Content-Type") || "";
    if (!/text\/|json|xml/.test(contentType)) {
      return textResult({ url, contentType, message: "Use this public download URL; binary extraction is not performed." });
    }
    return textResult({ url, text: (await response.text()).slice(0, 50_000) });
  });

  server.registerTool("list_documents", {
    description: "List the approved public Data Room manifest or one folder.",
    inputSchema: z.object({ folder: z.string().max(500).optional() })
  }, async ({ folder = "" }) => {
    const manifest = await checkedJson(await env.DATA_ROOM.fetch(
      new Request(`${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/files_manifest.json`)
    ));
    if (!Object.hasOwn(manifest, folder)) throw new Error("Folder was not found.");
    return textResult({ folder, items: manifest[folder] });
  });

  server.registerTool("get_public_financials", {
    description: "Read the current authorized public HOA financial snapshot, including publication details when present.",
    inputSchema: z.object({})
  }, async () => {
    const response = await env.PORTAL.fetch(
      new Request(`${env.PORTAL_ORIGIN || PORTAL_ORIGIN}/financials_live.json`)
    );
    if (response.status === 404) {
      return textResult({
        available: false,
        message: "The public financial snapshot has not been published yet."
      });
    }
    return textResult(await checkedJson(response));
  });

  server.registerTool("list_public_events", {
    description: "List upcoming public community events from the HOA Events Worker.",
    inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional() })
  }, async ({ limit = 50 }) => {
    const response = await env.EVENTS.fetch(new Request(`${env.EVENTS_ORIGIN || EVENTS_ORIGIN}/api/events`));
    const payload = await checkedJson(response);
    return textResult({ ...payload, events: (payload.events || []).slice(0, limit) });
  });

  server.registerTool("get_weather", {
    description: "Return current public observations and a seven-day forecast from the HOA Tempest weather station.",
    inputSchema: z.object({})
  }, async () => {
    const url = `${env.WEATHER_ORIGIN || WEATHER_ORIGIN}/api/weather`;
    const response = await env.WEATHER.fetch(new Request(url));
    return textResult({
      sourceUrl: url,
      widgetUrl: env.WEATHER_ORIGIN || WEATHER_ORIGIN,
      status: response.status,
      ...(await checkedJson(response))
    });
  });

  server.registerTool("list_public_capabilities", {
    description: "List this server's public read-only data sources and constraints.",
    inputSchema: z.object({})
  }, async () => textResult({
    readOnly: true,
    sources: ["portal pages", "Data Room", "events", "weather", "authorized financial snapshot"],
    excluded: ["credentials", "private MCP upstreams", "resident directory", "write operations"]
  }));

  return server;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/health" || path === "/ready") {
      const checks = {
        retrieval: Boolean(env.RETRIEVAL),
        portal: Boolean(env.PORTAL),
        dataRoom: Boolean(env.DATA_ROOM),
        events: Boolean(env.EVENTS),
        weather: Boolean(env.WEATHER)
      };
      const ready = Object.values(checks).every(Boolean);
      return Response.json({
        service: "public-mcp",
        environment: env.ENVIRONMENT || "production",
        version: env.RELEASE_VERSION || "unknown",
        status: ready ? "ready" : "not-ready",
        readOnly: true,
        checks: path === "/ready" ? checks : undefined
      }, { status: path === "/ready" && !ready ? 503 : 200, headers: { "Cache-Control": "no-store" } });
    }
    if (path === "/.well-known/oauth-protected-resource" ||
        path === "/.well-known/oauth-protected-resource/mcp") {
      return Response.json(protectedResourceMetadata(url.origin));
    }
    if (path === "/.well-known/oauth-authorization-server") {
      return Response.json(authorizationServerMetadata(url.origin));
    }
    if (path === "/oauth/authorize") return authorize(request, env, url.origin);
    if (path === "/oauth/token") return token(request, env, url.origin);
    if (path === "/api/vectorize-sync") {
      return env.RETRIEVAL.fetch(new Request("https://retrieval.internal/sync", request));
    }
    if (path !== "/mcp") return notFoundResponse(request);
    if (path === "/mcp" && oauthEnabled(env) && !(await authorized(request, env))) {
      return new Response("Unauthorized", { status: 401 });
    }
    return createMcpHandler(() => createServer(env))(request, env, ctx);
  }
};

const MCP_RESOURCE = "https://mcp.westminsterhoa.com/mcp";

function protectedResourceMetadata(origin) {
  return {
    resource: origin === "https://mcp.westminsterhoa.com"
      ? MCP_RESOURCE
      : `${origin}/mcp`,
    authorization_servers: [origin],
    scopes_supported: ["mcp:service"],
    bearer_methods_supported: ["header"]
  };
}

function authorizationServerMetadata(origin) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    scopes_supported: ["mcp:service"],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "client_credentials"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
    code_challenge_methods_supported: ["S256"]
  };
}

function oauthEnabled(env) {
  return Boolean(env.OAUTH_CODES && env.OAUTH_STORE && env.ALEXA_OAUTH_CLIENT_ID &&
    env.ALEXA_OAUTH_CLIENT_SECRET && env.ALEXA_OAUTH_REDIRECT_URIS);
}

async function authorize(request, env, origin) {
  if (!oauthEnabled(env)) return new Response("Alexa OAuth is not configured.", { status: 503 });
  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id");
  const redirectUri = url.searchParams.get("redirect_uri");
  const responseType = url.searchParams.get("response_type");
  const state = url.searchParams.get("state");
  const challenge = url.searchParams.get("code_challenge");
  const challengeMethod = url.searchParams.get("code_challenge_method");
  const resource = url.searchParams.get("resource") || protectedResourceMetadata(origin).resource;
  const scope = url.searchParams.get("scope") || "mcp:service";
  const allowedRedirects = new Set(env.ALEXA_OAUTH_REDIRECT_URIS.split(",").map(value => value.trim()));
  if (request.method === "GET") {
    const error = validateAuthorizationRequest({
      clientId, redirectUri, responseType, state, challenge, challengeMethod, resource, scope, allowedRedirects, env, origin
    });
    if (error) return new Response(error, { status: 400 });
    const consent = await createConsentCookie(env.ALEXA_OAUTH_CLIENT_SECRET, {
      clientId, redirectUri, state, challenge, resource, scope
    });
    return new Response(consentPage({
      action: `${origin}/oauth/authorize`,
      clientId, redirectUri, state, challenge, resource, scope
    }), { headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Set-Cookie": consent
    } });
  }
  if (request.method !== "POST") return new Response("Method Not Allowed", {
    status: 405,
    headers: { Allow: "GET, POST" }
  });
  if (!request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")) {
    return new Response("Expected form data.", { status: 415 });
  }
  const raw = await request.text();
  if (raw.length > 8_192) return new Response("Request is too large.", { status: 413 });
  const body = new URLSearchParams(raw);
  const values = Object.fromEntries(body);
  const error = validateAuthorizationRequest({
    clientId: values.client_id,
    redirectUri: values.redirect_uri,
    responseType: "code",
    state: values.state,
    challenge: values.code_challenge,
    challengeMethod: "S256",
    resource: values.resource,
    scope: values.scope,
    allowedRedirects,
    env,
    origin
  });
  if (error) return new Response(error, { status: 400 });
  if (!await validConsentCookie(request, env.ALEXA_OAUTH_CLIENT_SECRET, values)) {
    return new Response("OAuth consent session is invalid or expired.", { status: 403 });
  }
  if (values.decision !== "allow") return redirect(values.redirect_uri, { error: "access_denied", state: values.state });
  const code = randomToken(32);
  const stored = await env.OAUTH_STORE.getByName("oauth").fetch(
    "https://oauth-store.internal/store-code",
    {
      method: "POST",
      body: JSON.stringify({
        code,
        expiresAt: Date.now() + 300_000,
        record: {
          clientId: values.client_id,
          redirectUri: values.redirect_uri,
          challenge: values.code_challenge,
          resource: values.resource,
          scope: values.scope
        }
      })
    }
  );
  if (!stored.ok) throw new Error(`OAuth code storage failed: ${stored.status}`);
  return redirect(values.redirect_uri, { code, state: values.state });
}

function validateAuthorizationRequest(input) {
  if (!timingSafeEqual(input.clientId, input.env.ALEXA_OAUTH_CLIENT_ID)) return "Unknown OAuth client.";
  if (!input.redirectUri || !input.allowedRedirects.has(input.redirectUri)) return "Invalid redirect URI.";
  if (input.responseType !== "code") return "Unsupported response type.";
  if (!validOAuthText(input.state, 1, 1024) ||
      !/^[A-Za-z0-9_-]{43}$/.test(input.challenge || "") ||
      input.challengeMethod !== "S256") {
    return "State and PKCE S256 are required.";
  }
  if (input.resource !== protectedResourceMetadata(input.origin).resource) return "Invalid resource.";
  if (input.scope !== "mcp:service") return "Invalid scope.";
  return null;
}

function consentPage(values) {
  const hidden = [
    ["client_id", values.clientId],
    ["redirect_uri", values.redirectUri],
    ["state", values.state],
    ["code_challenge", values.challenge],
    ["resource", values.resource],
    ["scope", values.scope]
  ].map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Authorize Alexa</title></head><body><main style="max-width:36rem;margin:10vh auto;font:16px system-ui">
<h1>Authorize Alexa+</h1><p>Allow Alexa+ to read public Westminster at Crabapple HOA documents, financial disclosures, events, and weather through the public MCP server?</p>
<form method="post" action="${escapeHtml(values.action)}">${hidden}
<button name="decision" value="allow">Authorize public data</button>
<button name="decision" value="deny">Deny</button></form></main></body></html>`;
}

async function token(request, env, origin) {
  if (!oauthEnabled(env)) return Response.json({ error: "temporarily_unavailable" }, { status: 503 });
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const contentType = request.headers.get("Content-Type") || "";
  if (!contentType.startsWith("application/x-www-form-urlencoded")) {
    return oauthError("invalid_request");
  }
  const raw = await request.text();
  if (raw.length > 8_192) return oauthError("invalid_request", 413);
  const body = new URLSearchParams(raw);
  const authorizationHeader = request.headers.get("Authorization");
  const basic = parseBasicClient(authorizationHeader);
  if (authorizationHeader && !basic) return oauthError("invalid_client", 401);
  if (basic && (body.has("client_id") || body.has("client_secret"))) {
    return oauthError("invalid_request");
  }
  const clientId = basic?.clientId || body.get("client_id");
  const clientSecret = basic?.clientSecret || body.get("client_secret");
  const validClientId = timingSafeEqual(clientId, env.ALEXA_OAUTH_CLIENT_ID);
  const validClientSecret = timingSafeEqual(clientSecret, env.ALEXA_OAUTH_CLIENT_SECRET);
  if (!validClientId || !validClientSecret) {
    return oauthError("invalid_client", 401);
  }
  const grantType = body.get("grant_type");
  const resource = body.get("resource");
  if (resource !== protectedResourceMetadata(origin).resource) return oauthError("invalid_target");
  if (grantType === "client_credentials") {
    if (body.get("scope") && body.get("scope") !== "mcp:service") return oauthError("invalid_scope");
    return issueToken(env, "mcp:service", resource);
  }
  if (grantType !== "authorization_code") return oauthError("unsupported_grant_type");
  const code = body.get("code");
  const verifier = body.get("code_verifier");
  if (!validOAuthText(verifier, 43, 128) || !/^[A-Za-z0-9._~-]+$/.test(verifier || "") ||
      !validOAuthText(code, 64, 64)) {
    return oauthError("invalid_grant");
  }
  const consumed = await env.OAUTH_STORE.getByName("oauth").fetch(
    "https://oauth-store.internal/consume-code",
    { method: "POST", body: JSON.stringify({ code }) }
  );
  if (!consumed.ok) throw new Error(`OAuth code consumption failed: ${consumed.status}`);
  const storedCode = await consumed.json();
  if (!storedCode || !timingSafeEqual(storedCode.clientId, clientId) ||
      !timingSafeEqual(storedCode.resource, resource) ||
      !timingSafeEqual(storedCode.redirectUri, body.get("redirect_uri")) ||
      !timingSafeEqual(await pkceChallenge(verifier), storedCode.challenge)) {
    return oauthError("invalid_grant");
  }
  return issueToken(env, storedCode.scope, resource);
}

async function issueToken(env, scope, resource) {
  const accessToken = randomToken(32);
  await env.OAUTH_CODES.put(`token:${accessToken}`, JSON.stringify({
    scope, resource
  }), { expirationTtl: 3600 });
  return Response.json({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: 3600,
    scope
  }, { headers: { "Cache-Control": "no-store" } });
}

async function authorized(request, env) {
  const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") || "");
  if (!bearer || !/^[A-Fa-f0-9]{64}$/.test(bearer[1])) return false;
  const token = await env.OAUTH_CODES.get(`token:${bearer[1]}`, "json");
  return Boolean(token && token.scope === "mcp:service" &&
    token.resource === protectedResourceMetadata(new URL(request.url).origin).resource);
}

function parseBasicClient(header) {
  const match = /^Basic\s+(.+)$/i.exec(header || "");
  if (!match) return null;
  try {
    const decoded = atob(match[1]);
    const separator = decoded.indexOf(":");
    const clientId = separator >= 0 ? decoded.slice(0, separator) : "";
    const clientSecret = separator >= 0 ? decoded.slice(separator + 1) : "";
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  } catch {
    return null;
  }
}

function oauthError(error, status = 400) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

function redirect(uri, params) {
  const target = new URL(uri);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return Response.redirect(target, 302);
}

function randomToken(bytes) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map(value => value.toString(16).padStart(2, "0")).join("");
}

function validOAuthText(value, minimum, maximum) {
  return typeof value === "string" && value.length >= minimum && value.length <= maximum;
}

function timingSafeEqual(left, right) {
  const a = new TextEncoder().encode(String(left || ""));
  const b = new TextEncoder().encode(String(right || ""));
  const length = Math.max(a.length, b.length);
  let mismatch = a.length ^ b.length;
  for (let index = 0; index < length; index++) {
    mismatch |= (a[index] || 0) ^ (b[index] || 0);
  }
  return mismatch === 0;
}

async function sign(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function consentFingerprint(values) {
  const payload = [
    values.client_id ?? values.clientId,
    values.redirect_uri ?? values.redirectUri,
    values.state,
    values.code_challenge ?? values.challenge,
    values.resource,
    values.scope
  ];
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(payload))
  );
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function createConsentCookie(secret, values) {
  const expires = String(Date.now() + 300_000);
  const fingerprint = await consentFingerprint(values);
  const signature = await sign(secret, `${expires}.${fingerprint}`);
  return `hoa_oauth_consent=${expires}.${fingerprint}.${signature}; Path=/oauth/authorize; HttpOnly; Secure; SameSite=Lax; Max-Age=300`;
}

async function validConsentCookie(request, secret, values) {
  const cookie = request.headers.get("Cookie")?.match(/(?:^|;\s*)hoa_oauth_consent=([^;]+)/)?.[1];
  if (!cookie) return false;
  const [expires, fingerprint, signature] = cookie.split(".");
  if (!expires || !fingerprint || !signature || Number(expires) <= Date.now()) return false;
  return timingSafeEqual(fingerprint, await consentFingerprint(values)) &&
    timingSafeEqual(signature, await sign(secret, `${expires}.${fingerprint}`));
}

async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

async function checkedJson(response) {
  if (!response.ok) throw new Error(`Upstream request failed: ${response.status}`);
  return response.json();
}

async function getSearchChunk(env, id) {
  const now = Date.now();
  const cached = chunkCache.get(id);
  if (cached && now - cached.at < 60_000) return cached.value;
  const response = await env.DATA_ROOM.fetch(
    new Request(`${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/search-index/chunks/${id}.json`)
  );
  const value = response.ok ? await response.json() : null;
  chunkCache.set(id, { value, at: now });
  if (chunkCache.size > 200) chunkCache.delete(chunkCache.keys().next().value);
  return value;
}

async function getDataRoomDocuments(env) {
  const now = Date.now();
  if (cachedDataRoomDocuments && now - cachedDataRoomDocumentsAt < 60_000) return cachedDataRoomDocuments;
  const response = await env.DATA_ROOM.fetch(
    new Request(`${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/search-index/documents.json`)
  );
  cachedDataRoomDocuments = await checkedJson(response);
  cachedDataRoomDocumentsAt = now;
  return cachedDataRoomDocuments;
}

async function stableHash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value.toLowerCase().trim()));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}
