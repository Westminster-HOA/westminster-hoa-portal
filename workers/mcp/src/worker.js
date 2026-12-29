import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const PORTAL_ORIGIN = "https://westminster-hoa-portal.westminster-hoa.workers.dev";
const DATA_ROOM_ORIGIN = "https://data.westminsterhoa.com";
const EVENTS_ORIGIN = "https://events.westminsterhoa.com";
const WEATHER_ORIGIN = "https://weather.westminsterhoa.com";

function createServer(env) {
  const server = new McpServer({
    name: "Westminster HOA Public Data",
    version: "1.0.0"
  });

  server.registerTool("search_hoa", {
    description: "Search approved public HOA pages and Data Room documents.",
    inputSchema: z.object({ query: z.string().min(2).max(300), limit: z.number().int().min(1).max(20).optional() })
  }, async ({ query, limit = 10 }) => {
    const [portal, archive] = await Promise.all([
      env.PORTAL.fetch(new Request(`${env.PORTAL_ORIGIN || PORTAL_ORIGIN}/search.json`)),
      env.DATA_ROOM.fetch(new Request(`${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/repo_index.json`))
    ]);
    const candidates = [...((await checkedJson(portal)).items || []), ...((await checkedJson(archive)).files || [])];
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
    return textResult({ query, results });
  });

  server.registerTool("get_public_document", {
    description: "Read an approved public text document from the Data Room index.",
    inputSchema: z.object({ url: z.string().url() })
  }, async ({ url }) => {
    const allowedOrigin = new URL(env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN).origin;
    if (new URL(url).origin !== allowedOrigin) throw new Error("Document URL is outside the public HOA Data Room.");
    const index = await checkedJson(await env.DATA_ROOM.fetch(
      new Request(`${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/repo_index.json`)
    ));
    const indexed = (index.files || [])
      .filter(file => file.url === url)
      .sort((a, b) => (a.chunk || 0) - (b.chunk || 0));
    if (indexed.some(file => file.text)) {
      return textResult({
        url,
        title: indexed[0].title?.replace(/ \(part \d+\)$/, ""),
        extractionMethod: indexed[0].method || "text-index",
        chunks: indexed.length,
        text: indexed.map(file => file.text).join("\n\n")
      });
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
    description: "Return the public weather widget URL and current rendered status.",
    inputSchema: z.object({})
  }, async () => {
    const response = await env.WEATHER.fetch(new Request(env.WEATHER_ORIGIN || WEATHER_ORIGIN));
    const html = await response.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 500);
    return textResult({ url: env.WEATHER_ORIGIN || WEATHER_ORIGIN, status: response.status, text });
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
  fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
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
    return createMcpHandler(() => createServer(env))(request, env, ctx);
  }
};

async function checkedJson(response) {
  if (!response.ok) throw new Error(`Upstream request failed: ${response.status}`);
  return response.json();
}

function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}
