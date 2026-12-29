function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}.`);
  return value;
}

async function requestJson(url, options, label) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const error = new Error(`${label} failed with HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function digitsToken() {
  return requestJson("https://connect.digits.com/v1/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: required("DIGITS_CLIENT_ID"),
      client_secret: required("DIGITS_CLIENT_SECRET")
    })
  }, "Digits token request");
}

async function rampToken() {
  const credentials = Buffer.from(
    `${required("RAMP_CLIENT_ID")}:${required("RAMP_CLIENT_SECRET")}`
  ).toString("base64");
  return requestJson("https://api.ramp.com/developer/v1/token", {
    method: "POST",
    headers: {
      authorization: `Basic ${credentials}`,
      "content-type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: "transactions:read treasury:read approvals:read bills:read"
    })
  }, "Ramp token request");
}

async function allPages(url, token, label, itemKey = "data") {
  const items = [];
  let next = new URL(url);
  while (next) {
    const body = await requestJson(next, {
      headers: { authorization: `Bearer ${token}` }
    }, label);
    if (!Array.isArray(body[itemKey])) throw new Error(`${label} returned no ${itemKey} array.`);
    items.push(...body[itemKey]);
    next = body.page?.next ? new URL(body.page.next) : body.next?.more && body.next.cursor
      ? (() => {
          const page = new URL(url);
          page.searchParams.set("cursor", body.next.cursor);
          return page;
        })()
      : null;
  }
  return items;
}

const [digits, ramp] = await Promise.all([digitsToken(), rampToken()]);
const entities = await allPages(
  "https://connect.digits.com/v1/organization/entities?limit=100",
  digits.access_token,
  "Digits entities",
  "entities"
);
const categories = {};
for (const entity of entities) {
  const url = new URL("https://connect.digits.com/v1/ledger/categories");
  url.searchParams.set("entity.id", entity.id);
  url.searchParams.set("limit", "100");
  categories[entity.id] = await allPages(
    url,
    digits.access_token,
    `Digits categories for ${entity.name}`,
    "categories"
  );
}
let rampAccounts = [];
let rampBankingWarning;
try {
  rampAccounts = await allPages(
    "https://api.ramp.com/developer/v1/banking/accounts?page_size=100",
    ramp.access_token,
    "Ramp banking accounts"
  );
} catch (error) {
  if (error.status !== 403) throw error;
  rampBankingWarning = "Ramp Treasury banking data is unavailable for this account (HTTP 403).";
  console.error(rampBankingWarning);
}
async function probeRamp(path) {
  try {
    const url = new URL(`https://api.ramp.com${path}`);
    url.searchParams.set("page_size", "2");
    const body = await requestJson(url, {
      headers: { authorization: `Bearer ${ramp.access_token}` }
    }, `Ramp probe ${path}`);
    return { accessible: true, recordsSeen: Array.isArray(body.data) ? body.data.length : 0 };
  } catch (error) {
    if (![401, 403].includes(error.status)) throw error;
    return { accessible: false, httpStatus: error.status };
  }
}
const [rampTransactions, rampBills] = await Promise.all([
  probeRamp("/developer/v1/transactions"),
  probeRamp("/developer/v1/bills")
]);

const output = {
  digits: entities.map(entity => ({
    id: entity.id,
    name: entity.name,
    categories: (categories[entity.id] || []).map(category => ({
      id: category.id,
      name: category.name,
      type: category.type,
      subtype: category.subtype
    }))
  })),
  ramp: {
    grantedScopes: ramp.scope,
    transactions: rampTransactions,
    bills: rampBills,
    bankingAccounts: rampAccounts.map(account => ({
      id: account.id,
      name: account.name,
      type: account.account_type
    })),
    warnings: rampBankingWarning ? [rampBankingWarning] : []
  }
};

process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
