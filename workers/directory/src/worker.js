import { handleDirectoryRequest } from "./handler.js";

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/directory") {
      return new Response("Not Found", { status: 404 });
    }
    return handleDirectoryRequest(request, env);
  }
};
