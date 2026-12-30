import fs from "node:fs";

const plan = JSON.parse(fs.readFileSync(new URL("../release-plan.json", import.meta.url), "utf8"));
const environment = process.argv.includes("--environment=staging") ? "staging" : "production";
const expectedVersion = process.argv.find(argument => argument.startsWith("--version="))?.split("=")[1];
const base = service => {
  const worker = plan.workers.find(item => item.service === service);
  if (!worker) throw new Error(`Unknown service "${service}".`);
  return environment === "staging" ? worker.stagingUrl : worker.productionUrl;
};

async function json(response, label) {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    throw new Error(`${label} failed: ${response.status} ${JSON.stringify(payload)}`);
  }
  return payload;
}

let portalReady;
for (let attempt = 1; attempt <= 6; attempt++) {
  portalReady = await json(
    await fetch(`${base("portal")}/ready`, {
      headers: { "User-Agent": "Westminster-HOA release contract test" }
    }),
    "Portal readiness"
  );
  if (!expectedVersion || portalReady.version === expectedVersion) break;
  if (attempt < 6) await new Promise(resolve => setTimeout(resolve, 5_000));
}
if (expectedVersion && portalReady.version !== expectedVersion) {
  throw new Error(`Portal SHA mismatch: expected ${expectedVersion}, received ${portalReady.version}`);
}

const chatResponse = await fetch(`${base("portal")}/api/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    messages: [{ role: "user", text: "How much did the HOA spend at AT&T this year?" }]
  })
});
const chat = await json(chatResponse, "Portal financial chat");
if (chatResponse.headers.get("X-Assistant-Mode") !== "aggregation" ||
    !String(chat.text).includes("$481.71")) {
  throw new Error(`Portal financial contract failed: ${JSON.stringify(chat)}`);
}

const directoryResponse = await fetch(`${base("directory")}/api/directory`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ password: "__invalid_contract_canary__" })
});
if (directoryResponse.status !== 401) {
  throw new Error(`Directory invalid-password contract failed: ${directoryResponse.status}`);
}

for (const pathname of ["/api/resident-listing", "/api/acc-request", "/api/community-violation"]) {
  const response = await fetch(`${base("forms")}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({})
  });
  if (response.status !== 415 && response.status !== 422) {
    throw new Error(`Forms validation contract failed for ${pathname}: ${response.status}`);
  }
}

const events = await json(
  await fetch(`${base("events")}/api/events?channel=contract`),
  "Events contract"
);
if (!Array.isArray(events.events)) throw new Error("Events contract returned no events array.");

const weather = await json(await fetch(`${base("weather")}/api/weather`), "Weather contract");
if (typeof weather.available !== "boolean") throw new Error("Weather contract has no availability state.");

const mcpBase = base("mcp");
const preflight = await fetch(`${mcpBase}/mcp`, { method: "OPTIONS" });
if (!preflight.ok || !preflight.headers.get("Access-Control-Allow-Methods")?.includes("POST")) {
  throw new Error("MCP preflight contract failed.");
}

async function mcpRequest(method, params = {}) {
  const response = await fetch(`${mcpBase}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  const text = await response.text();
  const data = text.split(/\n\n/)
    .map(block => block.split("\n").find(line => line.startsWith("data: "))?.slice(6))
    .find(Boolean);
  const payload = JSON.parse(data || text);
  if (!response.ok || payload.error) {
    throw new Error(`MCP ${method} failed: ${response.status} ${text}`);
  }
  return payload.result;
}

const initialized = await mcpRequest("initialize", {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "Westminster contract smoke test", version: "1.0.0" }
});
if (initialized.protocolVersion !== "2025-11-25") {
  throw new Error(`Unexpected MCP protocol version: ${initialized.protocolVersion}`);
}
const tools = await mcpRequest("tools/list");
const requiredTools = [
  "search_hoa",
  "get_public_document",
  "list_documents",
  "get_public_financials",
  "list_public_events",
  "get_weather",
  "list_public_capabilities"
];
if (requiredTools.some(name => !tools.tools.some(tool => tool.name === name))) {
  throw new Error("MCP tool inventory is incomplete.");
}

console.log(`Functional contracts passed for ${environment}: portal, directory, forms, events, weather, MCP.`);
