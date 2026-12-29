const accountId = "b6b99ff2-5654-4c22-a526-7e0ee9eaf783";
const apiKey = process.env.CHECKLY_API_KEY;
const activate = process.argv.includes("--activate");
if (!apiKey) throw new Error("Set CHECKLY_API_KEY in the environment.");

const headers = {
  "Authorization": `Bearer ${apiKey}`,
  "X-Checkly-Account": accountId,
  "Content-Type": "application/json"
};
const listResponse = await fetch("https://api.checklyhq.com/v1/checks", { headers });
const checks = await listResponse.json();
if (!listResponse.ok) throw new Error(`${listResponse.status} ${JSON.stringify(checks)}`);

for (const check of checks.filter(item => item.name?.startsWith("WHOA Production -"))) {
  const response = await fetch(
    `https://api.checklyhq.com/v1/checks/api/${check.id}?autoAssignAlerts=true`,
    {
      method: "PUT",
      headers,
      body: JSON.stringify({
        name: check.name,
        activated: activate,
        muted: false,
        doubleCheck: false,
        frequency: check.frequency,
        locations: check.locations,
        tags: check.tags,
        useGlobalAlertSettings: true,
        request: check.request,
        maxResponseTime: check.maxResponseTime || 15000
      })
    }
  );
  const text = await response.text();
  if (!response.ok) throw new Error(`${check.name}: ${response.status} ${text}`);
  console.log(`${activate ? "Activated" : "Paused"} ${check.name}`);
}
