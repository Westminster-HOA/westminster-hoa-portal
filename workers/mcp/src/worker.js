import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const PORTAL_ORIGIN = "https://westminster-hoa-portal.westminster-hoa.workers.dev";
const DATA_ROOM_ORIGIN = "https://data.westminsterhoa.com";
const EVENTS_ORIGIN = "https://events.westminsterhoa.com";
const WEATHER_ORIGIN = "https://weather.westminsterhoa.com";
let cachedDataRoomIndex;
let cachedDataRoomIndexAt = 0;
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
    const [portal, archive, eventsResponse, weatherResponse] = await Promise.all([
      env.PORTAL.fetch(new Request(`${env.PORTAL_ORIGIN || PORTAL_ORIGIN}/search.json`)),
      searchDataRoom(env, query),
      env.EVENTS.fetch(new Request(`${env.EVENTS_ORIGIN || EVENTS_ORIGIN}/api/events`)),
      env.WEATHER.fetch(new Request(`${env.WEATHER_ORIGIN || WEATHER_ORIGIN}/api/weather`))
    ]);
    const candidates = [
      ...((await checkedJson(portal)).items || []),
      ...archive,
      ...(await liveSearchCandidates(eventsResponse, weatherResponse))
    ];
    const terms = query.toLowerCase().split(/\W+/).filter(term => term.length > 2);
    const results = candidates
      .map(item => ({
        title: item.title,
        url: item.url || new URL(item.location, env.PORTAL_ORIGIN || PORTAL_ORIGIN).href,
        text: item.text || "",
        score: terms.reduce((score, term) => score + (`${item.title} ${item.text || ""}`.toLowerCase().includes(term) ? 1 : 0), 0)
      }))
      .filter(item => item.score)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    const response = textResult({ query, results });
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
    if (path === "/api/vectorize-sync") return syncVectors(request, env);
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
  return Boolean(env.OAUTH_CODES && env.ALEXA_OAUTH_CLIENT_ID &&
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
    return new Response(consentPage({
      action: `${origin}/oauth/authorize`,
      clientId, redirectUri, state, challenge, resource, scope
    }), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const body = new URLSearchParams(await request.text());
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
  if (values.decision !== "allow") return redirect(values.redirect_uri, { error: "access_denied", state: values.state });
  const code = randomToken(32);
  await env.OAUTH_CODES.put(`code:${code}`, JSON.stringify({
    clientId: values.client_id,
    redirectUri: values.redirect_uri,
    challenge: values.code_challenge,
    resource: values.resource,
    scope: values.scope
  }), { expirationTtl: 300 });
  return redirect(values.redirect_uri, { code, state: values.state });
}

function validateAuthorizationRequest(input) {
  if (input.clientId !== input.env.ALEXA_OAUTH_CLIENT_ID) return "Unknown OAuth client.";
  if (!input.redirectUri || !input.allowedRedirects.has(input.redirectUri)) return "Invalid redirect URI.";
  if (input.responseType !== "code") return "Unsupported response type.";
  if (!input.state || !input.challenge || input.challengeMethod !== "S256") {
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
  const body = new URLSearchParams(await request.text());
  const basic = parseBasicClient(request.headers.get("Authorization"));
  const clientId = basic?.clientId || body.get("client_id");
  const clientSecret = basic?.clientSecret || body.get("client_secret");
  if (clientId !== env.ALEXA_OAUTH_CLIENT_ID || clientSecret !== env.ALEXA_OAUTH_CLIENT_SECRET) {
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
  const stored = code ? JSON.parse(await env.OAUTH_CODES.get(`code:${code}`) || "null") : null;
  if (!stored || stored.clientId !== clientId || stored.resource !== resource ||
      stored.redirectUri !== body.get("redirect_uri") ||
      !verifier || await pkceChallenge(verifier) !== stored.challenge) {
    return oauthError("invalid_grant");
  }
  await env.OAUTH_CODES.delete(`code:${code}`);
  return issueToken(env, stored.scope, resource);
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
  if (!bearer) return false;
  const token = await env.OAUTH_CODES.get(`token:${bearer[1]}`, "json");
  return Boolean(token && token.scope === "mcp:service" &&
    token.resource === protectedResourceMetadata(new URL(request.url).origin).resource);
}

function parseBasicClient(header) {
  const match = /^Basic\s+(.+)$/i.exec(header || "");
  if (!match) return null;
  try {
    const [clientId, clientSecret] = atob(match[1]).split(":");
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

async function getDataRoomIndex(env) {
  const now = Date.now();
  if (cachedDataRoomIndex && now - cachedDataRoomIndexAt < 60_000) return cachedDataRoomIndex;
  const response = await env.DATA_ROOM.fetch(
    new Request(`${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/repo_index.json`)
  );
  cachedDataRoomIndex = await checkedJson(response);
  cachedDataRoomIndexAt = now;
  return cachedDataRoomIndex;
}

async function searchDataRoom(env, query) {
  if (env.AI && env.VECTORIZE) {
    try {
      const embedded = await env.AI.run("@cf/baai/bge-m3", { text: [query] });
      const vector = embedded?.data?.[0];
      if (Array.isArray(vector)) {
        const semantic = await env.VECTORIZE.query(vector, {
          topK: 20,
          returnMetadata: "all"
        });
        const results = semantic.matches
          .filter(match => match.metadata?.url && match.metadata?.text)
          .map(match => ({
            title: match.metadata.title,
            url: match.metadata.url,
            text: match.metadata.text,
            method: match.metadata.method || "vector",
            source: "Public Document",
            shardScore: match.score
          }));
        if (results.length) return results;
      }

      async function liveSearchCandidates(eventsResponse, weatherResponse) {
        const candidates = [];
        if (eventsResponse.ok) {
          const events = await eventsResponse.json();
          for (const event of events.events || []) {
            candidates.push({
              title: event.title || "Community event",
              url: event.url || `${EVENTS_ORIGIN}/api/events`,
              text: `${event.description || ""} ${event.location || ""} ${event.start || ""}`,
              source: "Public Event"
            });
          }
        }
        if (weatherResponse.ok) {
          const weather = await weatherResponse.json();
          candidates.push({
            title: "Current Westminster HOA Weather",
            url: `${WEATHER_ORIGIN}/api/weather`,
            text: JSON.stringify(weather),
            source: "Tempest Weather"
          });
        }
        return candidates;
      }
    } catch (error) {
      console.warn(JSON.stringify({
        message: "Semantic Data Room search failed; using keyword shards",
        error: String(error)
      }));
    }
  }
  const lexical = cachedSearchCandidates && Date.now() - cachedSearchCandidatesAt < 60_000
    ? scoreSearchCandidates(cachedSearchCandidates, query)
    : [];
  const requestedTerms = queryTermsLocal(query);
  if (lexical.length && lexical[0].shardScore >= requestedTerms.length * 5) {
    return lexical;
  }
  try {
    const response = await env.DATA_ROOM.fetch(new Request(
      `${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/search-index/candidates.json`
    ));
    if (response.ok) {
      cachedSearchCandidates = (await response.json()).candidates || [];
      cachedSearchCandidatesAt = Date.now();
      return scoreSearchCandidates(cachedSearchCandidates, query);
    }
  } catch (error) {
    console.warn(JSON.stringify({
      message: "Compact Data Room search failed; using keyword shards",
      error: String(error)
    }));
  }
  const base = env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN;
  const terms = [...new Set(query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/)
    .filter(term => term.length > 2))];
  const postings = await Promise.all(terms.map(async term => {
    const shard = /^[a-z0-9]/.test(term) ? term[0] : "_";
    const response = await env.DATA_ROOM.fetch(new Request(`${base}/search-index/${shard}.json`));
    if (!response.ok) throw new Error(`Search shard failed: ${response.status}`);
    return (await response.json())[term] || [];
  }));
  const scores = new Map();
  for (const posting of postings) {
    for (const [id, frequency] of posting) scores.set(id, (scores.get(id) || 0) + frequency);
  }

  let cachedSearchCandidates;
  let cachedSearchCandidatesAt = 0;

  function scoreSearchCandidates(candidates, query) {
    const terms = [...new Set(query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(/\s+/).filter(term => term.length > 2))];
    return candidates.map(candidate => {
      const title = candidate.title.toLowerCase();
      const text = candidate.text.toLowerCase();
      return {
        ...candidate,
        shardScore: terms.reduce((score, term) =>
          score + (title.includes(term) ? 5 : 0) + (text.includes(term) ? 2 : 0), 0)
      };
    }).filter(candidate => candidate.shardScore > 0)
      .sort((a, b) => b.shardScore - a.shardScore)
      .slice(0, 20);
  }
  const ids = [...scores].sort((a, b) => b[1] - a[1]).slice(0, 20);
  const chunks = await Promise.all(ids.map(([id]) => getSearchChunk(env, id)));
  return chunks.filter(Boolean).map((chunk, index) => ({
    ...chunk,
    shardScore: ids[index][1]
  }));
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

function queryTermsLocal(query) {
  return [...new Set(query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/).filter(term => term.length > 2))];
}

async function syncVectors(request, env) {
  if (!env.VECTORIZE || !env.AI) return new Response("Vector search is not configured.", { status: 503 });
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") || "")?.[1];
  if (!token || !(await verifyGitHubActionsToken(token))) {
    return new Response("Unauthorized", { status: 401 });
  }
  let payload;
  try {
    payload = await request.json();
  } catch {
    return new Response("Invalid JSON.", { status: 400 });
  }
  if (payload?.deleteIds) {
    if (!Array.isArray(payload.deleteIds) || payload.deleteIds.length > 1000 ||
        payload.deleteIds.some(id => typeof id !== "string")) {
      return new Response("Invalid vector deletion batch.", { status: 400 });
    }
    await env.VECTORIZE.deleteByIds(payload.deleteIds);
    return Response.json({ deleted: payload.deleteIds.length });
  }
  const chunks = payload;
  if (!Array.isArray(chunks) || !chunks.length || chunks.length > 4 ||
      chunks.some(chunk => !chunk.id || !chunk.text || chunk.text.length > 6000 ||
        !chunk.title || !chunk.url)) {
    return new Response("Invalid vector batch.", { status: 400 });
  }
  const embedded = await env.AI.run("@cf/baai/bge-m3", {
    text: chunks.map(chunk => chunk.text)
  });
  if (!Array.isArray(embedded?.data) || embedded.data.length !== chunks.length) {
    throw new Error("Workers AI returned an invalid embedding batch.");
  }
  await env.VECTORIZE.upsert(chunks.map((chunk, index) => ({
    id: chunk.id,
    values: embedded.data[index],
    metadata: {
      title: chunk.title.slice(0, 512),
      url: chunk.url,
      text: chunk.text.slice(0, 2000),
      method: chunk.method || "vector",
      sha256: chunk.sha256
    }
  })));
  return Response.json({ synced: chunks.length });
}

let githubJwks;
let githubJwksAt = 0;
async function verifyGitHubActionsToken(token) {
  try {
    const [encodedHeader, encodedPayload, encodedSignature] = token.split(".");
    if (!encodedHeader || !encodedPayload || !encodedSignature) return false;
    const header = JSON.parse(atobUrl(encodedHeader));
    const payload = JSON.parse(atobUrl(encodedPayload));
    if (payload.iss !== "https://token.actions.githubusercontent.com" ||
        payload.aud !== "westminster-vectorize" ||
        payload.repository !== "Westminster-HOA/westminster-hoa-data-room" ||
        payload.ref !== "refs/heads/main" ||
        payload.event_name !== "workflow_dispatch" ||
        payload.workflow !== "Sync Data Room Vector Search" ||
        !payload.exp || payload.exp * 1000 < Date.now()) return false;
    const now = Date.now();
    if (!githubJwks || now - githubJwksAt > 3600_000) {
      const response = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks");
      if (!response.ok) return false;
      githubJwks = await response.json();
      githubJwksAt = now;
    }
    const jwk = githubJwks.keys.find(key => key.kid === header.kid);
    if (!jwk || header.alg !== "RS256") return false;
    const key = await crypto.subtle.importKey("jwk", jwk, {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256"
    }, false, ["verify"]);
    return crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      base64UrlBytes(encodedSignature),
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
    );
  } catch {
    return false;
  }
}

function atobUrl(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), character => character.charCodeAt(0)));
}

function base64UrlBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}

function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}
