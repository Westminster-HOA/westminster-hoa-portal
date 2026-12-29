import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.js";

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
    OAUTH_CODES: {}
  };
  const blocked = await worker.fetch(new Request(
    "https://mcp.example/mcp"
  ), configured, {});
  assert.equal(blocked.status, 401);
  assert.equal(blocked.headers.get("WWW-Authenticate"), null);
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
