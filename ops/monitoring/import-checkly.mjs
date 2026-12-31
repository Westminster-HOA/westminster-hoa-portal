import fs from "node:fs";

const apiKey = process.env.CHECKLY_API_KEY;
if (!apiKey) throw new Error("Set CHECKLY_API_KEY in the environment.");

const config = JSON.parse(fs.readFileSync(new URL("./checkly-checks.json", import.meta.url), "utf8"));
const endpoint = "https://api.checklyhq.com/v1/checks/api";
const headers = {
  "Authorization": `Bearer ${apiKey}`,
  "X-Checkly-Account": config.accountId,
  "Content-Type": "application/json"
};

const existingResponse = await fetch("https://api.checklyhq.com/v1/checks", { headers });
const existingText = await existingResponse.text();
if (!existingResponse.ok) {
  throw new Error(`Unable to inspect existing checks: ${existingResponse.status} ${existingText}`);
}
const existingNames = new Set(JSON.parse(existingText).map(check => check.name));

for (const check of config.checks) {
  if (existingNames.has(check.name)) {
    console.log(`Skipped existing ${check.name}`);
    continue;
  }
  const expectedStatus = check.expectedStatus || 200;
  const response = await fetch(`${endpoint}?autoAssignAlerts=true`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: check.name,
      activated: false,
      muted: false,
      doubleCheck: true,
      frequency: check.frequency,
      locations: ["us-east-1"],
      tags: check.tags,
      useGlobalAlertSettings: true,
      maxResponseTime: check.responseTimeLimitMs || 15000,
      request: {
        method: check.method || "GET",
        url: check.url,
        followRedirects: true,
        body: check.body || "",
        bodyType: check.body ? "JSON" : "NONE",
        headers: check.body ? [{ key: "Content-Type", value: "application/json" }] : [],
        assertions: [
          { source: "STATUS_CODE", comparison: "EQUALS", target: String(expectedStatus) }
        ]
      }
    })
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${check.name}: ${response.status} ${text}`);
  console.log(`Created ${check.name}`);
}

console.log(`Created paused checks within the configured ${config.monthlyApiRunBudget}/${config.hobbyLimit} monthly API-run budget.`);
