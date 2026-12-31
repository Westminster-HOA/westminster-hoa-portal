import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.js";

function oauthEnvironment(overrides = {}) {
  let storedCode = null;
  const env = {
    ALEXA_OAUTH_CLIENT_ID: "alexa-client",
    ALEXA_OAUTH_CLIENT_SECRET: "client-secret",
    ALEXA_OAUTH_REDIRECT_URIS: "https://alexa.example/callback",
    OAUTH_CODES: {
      put: async () => {},
      get: async () => null
    },
    OAUTH_STORE: {
      getByName() {
        return {
          fetch: async (url, init) => {
            const body = JSON.parse(init.body);
            if (new URL(url).pathname === "/store-code") {
              storedCode = { code: body.code, ...body.record };
              return new Response(null, { status: 204 });
            }
            if (!storedCode || storedCode.code !== body.code) return Response.json(null);
            const record = storedCode;
            storedCode = null;
            return Response.json(record);
          }
        };
      }
    },
    ...overrides
  };
  return { env, getStoredCode: () => storedCode };
}

async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

test("MCP health is public and read-only", async () => {
  const env = { RETRIEVAL: {}, PORTAL: {}, DATA_ROOM: {}, EVENTS: {}, WEATHER: {} };
  const response = await worker.fetch(new Request("https://mcp.example/ready"), env, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    service: "public-mcp",
    environment: "production",
    version: "unknown",
    status: "ready",
    readOnly: true,
    checks: { retrieval: true, portal: true, dataRoom: true, events: true, weather: true }
  });
});

test("publishes Alexa OAuth discovery metadata", async () => {
  const env = {};
  const resource = await worker.fetch(new Request(
    "https://mcp.example/.well-known/oauth-protected-resource/mcp"
  ), env, {});
  assert.equal(resource.status, 200);
  assert.equal((await resource.json()).resource, "https://mcp.example/mcp");
  const server = await worker.fetch(new Request(
    "https://mcp.example/.well-known/oauth-authorization-server"
  ), env, {});
  const metadata = await server.json();
  assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]);
  assert.ok(metadata.grant_types_supported.includes("authorization_code"));
});

test("requires a bearer token only after Alexa OAuth is configured", async () => {
  const baseEnv = { PORTAL: {}, DATA_ROOM: {}, EVENTS: {}, WEATHER: {} };
  baseEnv.RETRIEVAL = {};
  const unauthenticated = await worker.fetch(new Request(
    "https://mcp.example/mcp"
  ), baseEnv, {});
  assert.notEqual(unauthenticated.status, 401);

  const configured = {
    ...baseEnv,
    ALEXA_OAUTH_CLIENT_ID: "client",
    ALEXA_OAUTH_CLIENT_SECRET: "secret",
    ALEXA_OAUTH_REDIRECT_URIS: "https://alexa.example/callback",
    OAUTH_CODES: {},
    OAUTH_STORE: {}
  };
  const blocked = await worker.fetch(new Request(
    "https://mcp.example/mcp"
  ), configured, {});
  assert.equal(blocked.status, 401);
  assert.equal(blocked.headers.get("WWW-Authenticate"), null);
});

test("OAuth consent is CSRF-bound and rejects forged POSTs", async () => {
  const { env } = oauthEnvironment();
  const challenge = await pkceChallenge("a".repeat(43));
  const params = new URLSearchParams({
    client_id: "alexa-client",
    redirect_uri: "https://alexa.example/callback",
    response_type: "code",
    state: "request-state",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: "https://mcp.example/mcp",
    scope: "mcp:service"
  });
  const authorize = await worker.fetch(new Request(
    `https://mcp.example/oauth/authorize?${params}`
  ), env, {});
  assert.equal(authorize.status, 200);
  assert.match(authorize.headers.get("Set-Cookie"), /^hoa_oauth_consent=/);
  assert.match(authorize.headers.get("Content-Security-Policy"), /form-action 'self'/);

  const forged = await worker.fetch(new Request("https://mcp.example/oauth/authorize", {
    method: "POST",
    body: new URLSearchParams({
      client_id: "alexa-client",
      redirect_uri: "https://alexa.example/callback",
      state: "request-state",
      code_challenge: challenge,
      resource: "https://mcp.example/mcp",
      scope: "mcp:service",
      decision: "allow"
    })
  }), env, {});
  assert.equal(forged.status, 403);
});

test("OAuth authorization codes are consumed atomically and require valid PKCE", async () => {
  const { env, getStoredCode } = oauthEnvironment();
  const verifier = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123";
  const challenge = await pkceChallenge(verifier);
  const params = new URLSearchParams({
    client_id: "alexa-client",
    redirect_uri: "https://alexa.example/callback",
    response_type: "code",
    state: "request-state",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: "https://mcp.example/mcp",
    scope: "mcp:service"
  });
  const authorize = await worker.fetch(new Request(
    `https://mcp.example/oauth/authorize?${params}`
  ), env, {});
  const cookie = authorize.headers.get("Set-Cookie").split(";")[0];
  params.delete("response_type");
  params.delete("code_challenge_method");
  params.set("decision", "allow");
  const approved = await worker.fetch(new Request("https://mcp.example/oauth/authorize", {
    method: "POST",
    headers: { Cookie: cookie },
    body: params
  }), env, {});
  assert.equal(approved.status, 302);
  const code = getStoredCode()?.code;
  assert.equal(code.length, 64);

  const exchange = () => worker.fetch(new Request("https://mcp.example/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: "alexa-client",
      client_secret: "client-secret",
      code,
      code_verifier: verifier,
      redirect_uri: "https://alexa.example/callback",
      resource: "https://mcp.example/mcp"
    })
  }), env, {});
  const first = await exchange();
  assert.equal(first.status, 200);
  assert.equal((await first.json()).token_type, "Bearer");
  const replay = await exchange();
  assert.equal(replay.status, 400);
  assert.equal((await replay.json()).error, "invalid_grant");
});

test("OAuth token requests reject mixed or missing client authentication", async () => {
  const { env } = oauthEnvironment();
  const mixed = await worker.fetch(new Request("https://mcp.example/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa("alexa-client:client-secret")}`
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: "alexa-client",
      client_secret: "client-secret",
      resource: "https://mcp.example/mcp"
    })
  }), env, {});
  assert.equal(mixed.status, 400);
  assert.equal((await mixed.json()).error, "invalid_request");

  const missingType = await worker.fetch(new Request("https://mcp.example/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: "alexa-client",
      client_secret: "client-secret",
      resource: "https://mcp.example/mcp"
    })
  }), env, {});
  assert.equal(missingType.status, 400);
  assert.equal((await missingType.json()).error, "invalid_request");
});

test("MCP proxies the existing vector sync contract to retrieval", async () => {
  const request = new Request("https://mcp.example/api/vectorize-sync", {
    method: "POST",
    headers: { Authorization: "Bearer github-token" },
    body: JSON.stringify({ deleteIds: ["one"] })
  });
  const expected = Response.json({ deleted: 1 });
  const response = await worker.fetch(request, {
    RETRIEVAL: {
      fetch: async forwarded => {
        assert.equal(forwarded.url, "https://retrieval.internal/sync");
        assert.equal(forwarded.method, "POST");
        assert.equal(forwarded.headers.get("Authorization"), "Bearer github-token");
        assert.deepEqual(await forwarded.json(), { deleteIds: ["one"] });
        return expected;
      }
    }
  }, {});
  assert.equal(response, expected);
});
