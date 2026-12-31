import { handleAccRequest } from "../../../functions/api/acc-request.js";
import { handleResidentListingRequest } from "../../../functions/api/resident-listing.js";
import { handleViolationReport } from "../../../functions/api/violation-report.js";
import { handleHealthRequest } from "../../../src/worker-health.js";
import { notFoundResponse } from "../../../src/not-found.js";

export default {
  fetch(request, env) {
    const health = handleHealthRequest(request, "forms", env, {
      turnstile: Boolean(env.TURNSTILE_SECRET),
      zohoClient: Boolean(env.ZOHO_FORMS_CLIENT_ID && env.ZOHO_FORMS_CLIENT_SECRET),
      zohoToken: Boolean(env.ZOHO_FORMS_REFRESH_TOKEN)
    });
    if (health) return health;

    const url = new URL(request.url);
    if (url.pathname === "/api/resident-listing") {
      return handleResidentListingRequest(request, env);
    }
    if (url.pathname === "/api/acc-request") {
      return handleAccRequest(request, env);
    }
    if (url.pathname === "/api/community-violation") {
      return handleViolationReport(request, env);
    }
    return notFoundResponse(request);
  }
};
