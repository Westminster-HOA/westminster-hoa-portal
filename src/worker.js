// src/worker.js
import { onRequestPost as handleChatPost } from "../functions/api/chat.js";
import { handleHealthRequest } from "./worker-health.js";
import { notFoundResponse } from "./not-found.js";
import {
  directoryIdentity,
  logoutDirectoryAuth,
  startDirectoryAuth,
  verifyDirectoryAuth
} from "./auth0-directory.js";

const LEGACY_REDIRECTS = new Map([
  ["/find-us/", "/community/contact/"],
  ["/find-us", "/community/contact/"],
  ["/residents/", "/directory/"],
  ["/residents", "/directory/"],
  ["/submit-a-ticket/", "/community/support/"],
  ["/submit-a-ticket", "/community/support/"],
  ["/board/", "/governance/"],
  ["/board", "/governance/"],
  ["/privacy-policy/", "/legal/privacy/"],
  ["/privacy-policy", "/legal/privacy/"],
  ["/cookie-policy/", "/legal/cookies/"],
  ["/cookie-policy", "/legal/cookies/"],
  ["/terms-of-use/", "/legal/terms/"],
  ["/terms-of-use", "/legal/terms/"],
  ["/wireless-internet/", "/legal/wireless-internet/"],
  ["/wireless-internet", "/legal/wireless-internet/"]
]);

async function withCacheHeaders(request, response) {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);
  const html = response.headers.get("Content-Type")?.includes("text/html");
  const nonce = html && !gzipOnlyForPingdom(request) ? randomNonce() : null;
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
  headers.set("Cache-Control", html
    ? "private, no-store"
    : immutable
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
  headers.set("X-Permitted-Cross-Domain-Policies", "none");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (["/financials_live.json", "/search.json"].includes(url.pathname)) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set(
      "CDN-Cache-Control",
      "public, max-age=300, stale-while-revalidate=86400"
    );
  }
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  headers.set("X-Frame-Options", "DENY");
  if (html) {
    headers.set("Content-Security-Policy", [
      "default-src 'self'",
      nonce
        ? `script-src 'self' blob: https://challenges.cloudflare.com 'nonce-${nonce}'`
        : "script-src 'self' 'unsafe-inline' blob: https://challenges.cloudflare.com",
      nonce
        ? `style-src 'self' 'nonce-${nonce}' 'sha256-Nk5Tcy2HEO0+kTtBd2KP748H4Ox254jIzqewi9hsQuY='`
        : "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' https://data.westminsterhoa.com https://events.westminsterhoa.com https://challenges.cloudflare.com",
      "frame-src 'self' https://data.westminsterhoa.com https://weather.westminsterhoa.com https://plats.westminsterhoa.com https://view.officeapps.live.com https://challenges.cloudflare.com",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests"
    ].join("; "));
    headers.delete("Content-Length");
  }
  const body = nonce
    ? (await response.text())
      .replace(
        /<script([^>]*)>/g,
        (_, attributes) => `<script${/\bsrc=/.test(attributes)
          ? removeNonce(attributes)
          : replaceNonce(attributes, nonce)}>`
      )
      .replace(
        /<style([^>]*)>/g,
        (_, attributes) => `<style${replaceNonce(attributes, nonce)}>`
      )
    : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
    encodeBody: gzipOnlyForPingdom(request) && headers.get("Content-Encoding") === "gzip"
      ? "manual"
      : "automatic"
  });
}

function replaceNonce(attributes, nonce) {
  return `${removeNonce(attributes)} nonce="${nonce}"`;
}

function removeNonce(attributes) {
  return attributes.replace(/\snonce=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

function randomNonce() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function gzipOnlyForPingdom(request) {
  const userAgent = request.headers.get("User-Agent") || "";
  return /pingdom|yslow/i.test(userAgent);
}

function redirectWithHsts(location, status = 308) {
  return new Response(null, {
    status,
    headers: {
      Location: location.toString(),
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains"
    }
  });
}

function securityTxtResponse(request) {
  if (!["GET", "HEAD"].includes(request.method)) {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: {
        Allow: "GET, HEAD",
        "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }

  return new Response(request.method === "HEAD" ? null : [
    "Contact: mailto:board@westminsterhoa.com",
    "Expires: 2027-12-31T23:59:59.000Z",
    "Preferred-Languages: en",
    "Canonical: https://westminsterhoa.com/.well-known/security.txt",
    ""
  ].join("\n"), {
    headers: {
      "Cache-Control": "public, max-age=86400, must-revalidate",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "Content-Type": "text/plain; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "X-Permitted-Cross-Domain-Policies": "none"
    }
  });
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
      forms: Boolean(env.FORMS),
      chat: Boolean(env.ASSETS && env.DATA_ROOM && env.RETRIEVAL)
    });
    if (health) return health;

    const url = new URL(request.url);
    if (url.pathname === "/.well-known/security.txt") {
      return securityTxtResponse(request);
    }
    if (url.pathname === "/security.txt" && ["GET", "HEAD"].includes(request.method)) {
      return redirectWithHsts("https://westminsterhoa.com/.well-known/security.txt");
    }
    if (url.hostname === "www.westminsterhoa.com" && ["GET", "HEAD"].includes(request.method)) {
      url.hostname = "westminsterhoa.com";
      return redirectWithHsts(url);
    }
    if (url.pathname === "/ready/forms") {
      return env.FORMS.fetch(new Request("https://forms.internal/ready", request));
    }
    if (url.pathname === "/auth/directory/start") {
      return startDirectoryAuth(request, env);
    }
    if (url.pathname === "/auth/directory/verify") {
      return verifyDirectoryAuth(request, env);
    }
    if (url.pathname === "/auth/directory/logout") {
      return logoutDirectoryAuth(request, env);
    }
    const legacyTarget = LEGACY_REDIRECTS.get(url.pathname);
    if (legacyTarget) {
      return redirectWithHsts(new URL(legacyTarget + url.search, url.origin));
    }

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
      const identity = await directoryIdentity(request, env);
      if (!identity) return env.DIRECTORY.fetch(request);
      const forwarded = new Request(request);
      forwarded.headers.set("X-Directory-Email", identity.email);
      forwarded.headers.set("X-Directory-Subject", identity.subject);
      return env.DIRECTORY.fetch(forwarded);
    }

    if (["/api/resident-listing", "/api/acc-request", "/api/community-violation"].includes(url.pathname)) {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
      }
      return env.FORMS.fetch(request);
    }

    // Redirect bookmarks and cached clients from the old combined deployment.
    if (url.pathname.startsWith("/files/") ||
        ["/files_manifest.json", "/repo_index.json"].includes(url.pathname)) {
      if (!["GET", "HEAD"].includes(request.method)) {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return redirectWithHsts(`https://data.westminsterhoa.com${url.pathname}${url.search}`, 307);
    }

    const asset = await fetchAsset(request, env);
    return withCacheHeaders(
      request,
      asset.status === 404 ? notFoundResponse(request) : asset
    );
  }
};
