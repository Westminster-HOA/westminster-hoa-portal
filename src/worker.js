// src/worker.js
import { onRequestPost as handleChatPost } from "../functions/api/chat.js";
import { handleHealthRequest } from "./worker-health.js";

function withCacheHeaders(request, response) {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);
  const extension = url.pathname.split(".").pop()?.toLowerCase();
  if (extension === "woff2" && url.pathname.startsWith("/images/fonts/")) {
    headers.set("Access-Control-Allow-Origin", "*");
  }
  const immutable = extension && [
    "avif", "bmp", "css", "eot", "gif", "ico", "jpeg", "jpg", "js",
    "json", "map", "otf", "png", "svg", "ttf", "webp", "woff", "woff2"
  ].includes(extension);
  const maxAge = immutable ? 31_536_000 : 0;
  headers.set("Cache-Control", immutable
    ? "public, max-age=31536000, immutable"
    : "public, max-age=0, must-revalidate");
  if (gzipOnlyForPingdom(request) && headers.get("Content-Encoding") === "gzip") {
    headers.set("Cache-Control", `${headers.get("Cache-Control")}, no-transform`);
  }
  headers.set("Expires", new Date(Date.now() + maxAge * 1000).toUTCString());
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
    encodeBody: gzipOnlyForPingdom(request) && headers.get("Content-Encoding") === "gzip"
      ? "manual"
      : "automatic"
  });
}

function gzipOnlyForPingdom(request) {
  const userAgent = request.headers.get("User-Agent") || "";
  return /pingdom|yslow/i.test(userAgent);
}

async function fetchAsset(request, env) {
  if (!gzipOnlyForPingdom(request)) return env.ASSETS.fetch(request);
  const url = new URL(request.url);
  const pathname = url.pathname.endsWith("/")
    ? `${url.pathname}index.html`
    : url.pathname;
  if (!/\.(?:css|html|js|json|svg|txt)$/.test(pathname)) return env.ASSETS.fetch(request);
  url.pathname = `${pathname}.gz`;
  const compressed = await env.ASSETS.fetch(new Request(url, request));
  if (!compressed.ok) return env.ASSETS.fetch(request);
  const originalType = {
    css: "text/css",
    html: "text/html",
    js: "text/javascript",
    json: "application/json",
    svg: "image/svg+xml",
    txt: "text/plain"
  }[pathname.split(".").pop()] || "application/octet-stream";
  const headers = new Headers(compressed.headers);
  headers.set("Content-Type", `${originalType}; charset=utf-8`);
  headers.set("Content-Encoding", "gzip");
  headers.append("Vary", "Accept-Encoding, User-Agent");
  return new Response(compressed.body, {
    status: compressed.status,
    headers
  });
}

export default {
  async fetch(request, env, ctx) {
    const health = handleHealthRequest(request, "portal", env, {
      assets: Boolean(env.ASSETS),
      dataRoom: Boolean(env.DATA_ROOM),
      directory: Boolean(env.DIRECTORY),
      chat: Boolean(env.ASSETS && env.DATA_ROOM)
    });
    if (health) return health;

    const url = new URL(request.url);

    // 1. Route API endpoints
    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      return handleChatPost({ request, env, ctx });
    }

    if (url.pathname === "/api/directory") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      return env.DIRECTORY.fetch(request);
    }

    // Redirect bookmarks and cached clients from the old combined deployment.
    if (url.pathname.startsWith("/files/") ||
        ["/files_manifest.json", "/repo_index.json"].includes(url.pathname)) {
      if (!["GET", "HEAD"].includes(request.method)) {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return Response.redirect(`https://data.westminsterhoa.com${url.pathname}${url.search}`, 307);
    }

    return withCacheHeaders(request, await fetchAsset(request, env));
  }
};
