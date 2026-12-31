import { handleDirectoryRequest } from "./handler.js";
import { handleHealthRequest } from "../../../src/worker-health.js";
import { notFoundResponse } from "../../../src/not-found.js";

export default {
  fetch(request, env) {
    const health = handleHealthRequest(request, "directory", env, {
      directoryPassword: Boolean(env.DIRECTORY_PASSWORD),
      zohoClient: env.DIRECTORY_MOCK_DATA === "true" || Boolean(env.ZOHO_CLIENT_ID && env.ZOHO_CLIENT_SECRET),
      zohoToken: env.DIRECTORY_MOCK_DATA === "true" || Boolean(env.ZOHO_REFRESH_TOKEN),
      workbook: env.DIRECTORY_MOCK_DATA === "true" || Boolean(env.ZOHO_SHEET_WORKBOOK_ID)
    });
    if (health) return health;

    const url = new URL(request.url);
    if (url.pathname !== "/api/directory") {
      return notFoundResponse(request);
    }
    return handleDirectoryRequest(request, env);
  }
};
