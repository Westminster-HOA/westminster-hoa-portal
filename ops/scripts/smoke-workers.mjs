import fs from "node:fs";

const plan = JSON.parse(fs.readFileSync(new URL("../release-plan.json", import.meta.url), "utf8"));
const environment = process.argv.includes("--environment=staging") ? "staging" : "production";
const selected = process.argv.find(argument => argument.startsWith("--service="))?.split("=")[1];
const expectedVersion = process.argv.find(argument => argument.startsWith("--version="))?.split("=")[1];

const checks = plan.workers.filter(worker => !selected || worker.service === selected);
if (!checks.length) throw new Error(`No Worker found for service "${selected}".`);

for (const worker of checks) {
  const base = environment === "staging" ? worker.stagingUrl : worker.productionUrl;
  const response = await fetch(`${base}${worker.ready}`, {
    headers: { "User-Agent": "Westminster-HOA release smoke test" }
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.status !== "ready" || body?.environment !== environment) {
    throw new Error(`${worker.service} is not ready: ${response.status} ${JSON.stringify(body)}`);
  }
  if (expectedVersion && body.version !== expectedVersion) {
    throw new Error(`${worker.service} version mismatch: expected ${expectedVersion}, received ${body.version}`);
  }
  console.log(`${worker.service}: ready (${body.version})`);
}

console.log(`${checks.length} ${environment} Workers passed readiness checks.`);
