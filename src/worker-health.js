export function handleHealthRequest(request, service, env, dependencies = {}) {
  const pathname = new URL(request.url).pathname;
  if (pathname !== "/health" && pathname !== "/ready") return null;
  const checks = Object.fromEntries(
    Object.entries(dependencies).map(([name, ready]) => [name, Boolean(ready)])
  );
  const ready = Object.values(checks).every(Boolean);
  const status = pathname === "/ready" && !ready ? 503 : 200;
  return Response.json({
    service,
    environment: env.ENVIRONMENT || "production",
    version: env.RELEASE_VERSION || "unknown",
    status: pathname === "/ready" ? (ready ? "ready" : "not-ready") : "ok",
    checks: pathname === "/ready" ? checks : undefined
  }, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
