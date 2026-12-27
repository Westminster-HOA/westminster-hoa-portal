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

    // 2. Serve all static Zensical HTML, /files/*, JSON indexes & _redirects
    return env.ASSETS.fetch(request);
  }
};
