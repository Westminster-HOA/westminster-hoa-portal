const base = process.argv.find(arg => arg.startsWith("--base="))?.slice(7) ||
  "https://mcp.westminsterhoa.com";
const protocolVersion = "2025-11-25";

async function request(method, params = {}) {
  const response = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": protocolVersion
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  if (!response.ok) throw new Error(`${method} returned HTTP ${response.status}.`);
  const text = await response.text();
  const data = text.split(/\n\n/).map(block =>
    block.split("\n").find(line => line.startsWith("data: "))?.slice(6)
  ).find(Boolean);
  const payload = JSON.parse(data || text);
  if (payload.error) throw new Error(`${method} failed: ${payload.error.message}`);
  return payload.result;
}

const ready = await fetch(`${base}/ready`);
const readiness = await ready.json();
if (!ready.ok || readiness.status !== "ready" || !readiness.readOnly) {
  throw new Error(`MCP is not production-ready: ${ready.status} ${JSON.stringify(readiness)}`);
}

const preflight = await fetch(`${base}/mcp`, { method: "OPTIONS" });
if (!preflight.ok || preflight.headers.get("Access-Control-Allow-Methods")?.indexOf("POST") === -1) {
  throw new Error("MCP preflight did not advertise POST.");
}

const initialize = await request("initialize", {
  protocolVersion,
  capabilities: {},
  clientInfo: { name: "Alexa onboarding check", version: "1.0.0" }
});
const tools = await request("tools/list");
const required = [
  "search_hoa",
  "get_public_document",
  "list_documents",
  "get_public_financials",
  "list_public_events",
  "get_weather",
  "list_public_capabilities"
];
if (required.some(name => !tools.tools.some(tool => tool.name === name))) {
  throw new Error("MCP tool inventory is incomplete.");
}

console.log(JSON.stringify({
  protocolVersion: initialize.protocolVersion,
  readOnly: readiness.readOnly,
  tools: tools.tools.map(tool => tool.name)
}, null, 2));
