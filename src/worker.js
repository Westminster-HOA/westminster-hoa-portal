// src/worker.js
import { onRequestPost as handleChatPost } from "../functions/api/chat.js";
import { onRequestPost as handleDirectoryPost } from "../functions/api/directory.js";

export default {
  async fetch(request, env, ctx) {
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
      return handleDirectoryPost({ request, env, ctx });
    }

    // Redirect bookmarks and cached clients from the old combined deployment.
    if (url.pathname.startsWith("/files/") ||
        ["/files_manifest.json", "/repo_index.json"].includes(url.pathname)) {
      if (!["GET", "HEAD"].includes(request.method)) {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return Response.redirect(`https://data.westminsterhoa.com${url.pathname}${url.search}`, 307);
    }

    return env.ASSETS.fetch(request);
  }
};
