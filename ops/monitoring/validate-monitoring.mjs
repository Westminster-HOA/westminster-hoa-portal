import fs from "node:fs";

const checks = JSON.parse(fs.readFileSync(
  new URL("./checkly-checks.json", import.meta.url), "utf8"
));
const slos = JSON.parse(fs.readFileSync(
  new URL("./slo.json", import.meta.url), "utf8"
));

const names = new Set();
const monitoredServices = new Set();
let monthlyRuns = 0;

for (const check of checks.checks) {
  if (names.has(check.name)) throw new Error(`Duplicate Checkly check name: ${check.name}`);
  names.add(check.name);
  if (!Number.isSafeInteger(check.frequency) || check.frequency < 1) {
    throw new Error(`${check.name}: frequency must be a positive integer.`);
  }
  if (!Number.isSafeInteger(check.responseTimeLimitMs) || check.responseTimeLimitMs < 500) {
    throw new Error(`${check.name}: response-time limit is invalid.`);
  }
  if (!Array.isArray(check.tags) || !check.tags.includes("production")) {
    throw new Error(`${check.name}: production tag is required.`);
  }
  monthlyRuns += Math.floor((30 * 24 * 60) / check.frequency);
  if (check.tags.includes("contract")) continue;
  const service = check.tags.find(tag => slos.serviceObjectives[tag]);
  if (!service) throw new Error(`${check.name}: no matching service SLO.`);
  const objective = slos.serviceObjectives[service];
  if (check.frequency !== objective.probeFrequencyMinutes) {
    throw new Error(`${check.name}: frequency differs from ${service} SLO.`);
  }
  if (check.responseTimeLimitMs !== objective.responseTimeLimitMs) {
    throw new Error(`${check.name}: response limit differs from ${service} SLO.`);
  }
  monitoredServices.add(service);
}

for (const service of Object.keys(slos.serviceObjectives)) {
  if (!monitoredServices.has(service)) {
    throw new Error(`Missing readiness monitor for service SLO: ${service}`);
  }
}
if (monthlyRuns !== checks.monthlyApiRunBudget) {
  throw new Error(`Checkly budget mismatch: computed ${monthlyRuns}, configured ${checks.monthlyApiRunBudget}.`);
}
if (monthlyRuns > checks.hobbyLimit) {
  throw new Error(`Checkly budget exceeds Hobby limit: ${monthlyRuns}/${checks.hobbyLimit}.`);
}
if (checks.checks.length > checks.configuredCheckCap) {
  throw new Error(
    `Configured check cap exceeded: ${checks.checks.length}/${checks.configuredCheckCap}.`
  );
}

console.log(
  `Monitoring definitions valid: ${names.size} checks, ${monthlyRuns} runs/month, ` +
  `${Object.keys(slos.serviceObjectives).length} service SLOs.`
);
