import fs from "node:fs";

const plan = JSON.parse(fs.readFileSync(new URL("../release-plan.json", import.meta.url), "utf8"));
const environment = process.argv.includes("--environment=staging") ? "staging" : "production";
const selected = process.argv.find(argument => argument.startsWith("--service="))?.split("=")[1];
const expectedVersion = process.argv.find(argument => argument.startsWith("--version="))?.split("=")[1];

const checks = plan.workers.filter(worker => !selected || worker.service === selected);
if (!checks.length) throw new Error(`No Worker found for service "${selected}".`);

for (const worker of checks) {
  const base = environment === "staging" ? worker.stagingUrl : worker.productionUrl;
  let response;
  let body;
  for (let attempt = 1; attempt <= 6; attempt++) {
    response = await fetch(`${base}${worker.ready}`, {
      headers: { "User-Agent": "Westminster-HOA release smoke test" }
    });
    body = await response.json().catch(() => null);
    if (response.ok && body?.status === "ready" && (!expectedVersion || body.version === expectedVersion)) break;
    if (attempt < 6) await new Promise(resolve => setTimeout(resolve, 5_000));
  }
  if (!response.ok || body?.status !== "ready" || body?.environment !== environment) {
    throw new Error(`${worker.service} is not ready: ${response.status} ${JSON.stringify(body)}`);
  }
  if (expectedVersion && body.version !== expectedVersion) {
    throw new Error(`${worker.service} version mismatch: expected ${expectedVersion}, received ${body.version}`);
  }
  console.log(`${worker.service}: ready (${body.version})`);
}

if (environment === "production" && (!selected || ["directory", "forms"].includes(selected))) {
  for (const worker of plan.workers.filter(item =>
    ["directory", "forms"].includes(item.service) && (!selected || item.service === selected)
  )) {
    const disabledUrl = worker.service === "directory"
      ? "https://westminster-hoa-directory.westminster-hoa.workers.dev/ready"
      : "https://westminster-hoa-forms.westminster-hoa.workers.dev/ready";
    let disabledResponse;
    for (let attempt = 1; attempt <= 6; attempt++) {
      disabledResponse = await fetch(disabledUrl);
      if (!disabledResponse.ok) break;
      if (attempt < 6) await new Promise(resolve => setTimeout(resolve, 5_000));
    }
    if (disabledResponse?.ok) {
      throw new Error(`${worker.service} workers.dev fallback remains publicly available.`);
    }
  }
}

console.log(`${checks.length} ${environment} Workers passed readiness checks.`);
