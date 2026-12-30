// src/worker.js
import { onRequestPost as handleChatPost } from "../functions/api/chat.js";
import { handleAccRequest } from "../functions/api/acc-request.js";
import { handleResidentListingRequest } from "../functions/api/resident-listing.js";
import { handleHealthRequest } from "./worker-health.js";

function withCacheHeaders(request, response) {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);
  const extension = url.pathname.split(".").pop()?.toLowerCase();
  if (extension === "woff2" && url.pathname.startsWith("/images/fonts/")) {
    headers.set("Access-Control-Allow-Origin", "*");
  }
  const hashedAsset = /(?:[.-][a-f0-9]{8,}|[0-9a-f]{32,})(?:\.gz)?$/.test(
    url.pathname.replace(/\.[^.]+$/, "")
  );
  const immutable = response.ok && hashedAsset && extension && [
    "avif", "bmp", "css", "eot", "gif", "ico", "jpeg", "jpg", "js",
    "json", "map", "otf", "png", "svg", "ttf", "webp", "woff", "woff2"
  ].includes(extension);
  const staticExtension = extension && [
    "css", "eot", "gif", "ico", "jpeg", "jpg", "js", "png", "svg", "ttf",
    "webp", "woff", "woff2"
  ].includes(extension);
  const maxAge = immutable ? 31_536_000 : (response.ok && staticExtension ? 86_400 : 0);
  headers.set("Cache-Control", immutable
    ? "public, max-age=31536000, immutable"
    : response.ok && staticExtension
      ? "public, max-age=86400, must-revalidate"
      : "public, max-age=0, must-revalidate");
  if (!response.ok) headers.delete("ETag");
  if (gzipOnlyForPingdom(request) && headers.get("Content-Encoding") === "gzip") {
    headers.set("Cache-Control", `${headers.get("Cache-Control")}, no-transform`);
  }
  headers.set("Expires", new Date(Date.now() + maxAge * 1000).toUTCString());
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (response.headers.get("Content-Type")?.includes("text/html")) {
    headers.set("Content-Security-Policy", [
      "default-src 'self' data: blob:",
      "script-src 'self' 'unsafe-inline' blob: https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://data.westminsterhoa.com https://events.westminsterhoa.com https://challenges.cloudflare.com",
      "frame-src 'self' https://data.westminsterhoa.com https://weather.westminsterhoa.com https://plats.westminsterhoa.com https://view.officeapps.live.com https://challenges.cloudflare.com",
      "worker-src 'self' blob:",
      "base-uri 'self'",
      "form-action 'self'"
    ].join("; "));
  }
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
      chat: Boolean(env.ASSETS && env.DATA_ROOM && env.RETRIEVAL)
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

    if (url.pathname === "/api/resident-listing") {
      return handleResidentListingRequest(request, env);
    }

    if (url.pathname === "/api/acc-request") {
      return handleAccRequest(request, env);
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
