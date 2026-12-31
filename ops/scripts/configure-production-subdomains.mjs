const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || "f5c637c4c73fdb76ef0e612af061149f";
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error("Set CLOUDFLARE_API_TOKEN.");

for (const scriptName of ["westminster-hoa-directory", "westminster-hoa-forms"]) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}/subdomain`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ enabled: false, previews_enabled: false })
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    throw new Error(
      `${scriptName} subdomain update failed: ${response.status} ${JSON.stringify(payload)}`
    );
  }
  console.log(`${scriptName}: workers.dev and preview URLs disabled`);
}
