import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}.`);
  return value;
}

async function requestJson(fetchImpl, url, options, label) {
  const response = await fetchImpl(url, options);
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`${label} failed with ${response.status}: ${body.slice(0, 500)}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

export async function getDigitsToken(fetchImpl = fetch) {
  return requestJson(fetchImpl, "https://connect.digits.com/v1/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: required("DIGITS_CLIENT_ID"),
      client_secret: required("DIGITS_CLIENT_SECRET")
    })
  }, "Digits token request");
}

export async function getRampToken(fetchImpl = fetch) {
  const credentials = Buffer.from(
    `${required("RAMP_CLIENT_ID")}:${required("RAMP_CLIENT_SECRET")}`
  ).toString("base64");
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "transactions:read treasury:read approvals:read bills:read"
  });
  return requestJson(fetchImpl, "https://api.ramp.com/developer/v1/token", {
    method: "POST",
    headers: {
      authorization: `Basic ${credentials}`,
      "content-type": "application/x-www-form-urlencoded"
    },
    body
  }, "Ramp token request");
}

function addEntitySelector(url, entityId) {
  if (entityId) url.searchParams.set("entity.id", entityId);
  return url;
}

export async function fetchDigitsBalanceSheet({ asOfDate, accessToken, entityId, fetchImpl = fetch }) {
  const url = addEntitySelector(
    new URL("https://connect.digits.com/v1/ledger/statement/balance-sheet"),
    entityId
  );
  url.searchParams.set("startDate", asOfDate);
  url.searchParams.set("endDate", asOfDate);
  url.searchParams.set("interval", "Month");
  return requestJson(fetchImpl, url, {
    headers: { authorization: `Bearer ${accessToken}` }
  }, "Digits balance-sheet request");
}

export async function fetchRampTransactions({
  accessToken,
  fromDate,
  toDate,
  fetchImpl = fetch
}) {
  const transactions = [];
  let url = new URL("https://api.ramp.com/developer/v1/transactions");
  url.searchParams.set("state", "CLEARED");
  url.searchParams.set("all_requirements_met_and_approved", "true");
  url.searchParams.set("from_date", `${fromDate}T00:00:00Z`);
  url.searchParams.set("to_date", `${toDate}T23:59:59Z`);
  url.searchParams.set("order_by_date_desc", "true");
  url.searchParams.set("page_size", "100");

  while (url) {
    const body = await requestJson(fetchImpl, url, {
      headers: { authorization: `Bearer ${accessToken}` }
    }, "Ramp transactions request");
    if (!Array.isArray(body.data)) throw new Error("Ramp transaction response is missing data.");
    transactions.push(...body.data);
    url = body.page?.next ? new URL(body.page.next) : null;
  }
  return transactions;
}

export async function fetchRampBills({
  accessToken,
  fromDate,
  toDate,
  fetchImpl = fetch
}) {
  const url = new URL("https://api.ramp.com/developer/v1/bills");
  url.searchParams.set("approval_status", "APPROVED");
  url.searchParams.set("payment_status", "PAID");
  url.searchParams.set("from_issued_date", `${fromDate}T00:00:00Z`);
  url.searchParams.set("to_issued_date", `${toDate}T23:59:59Z`);
  url.searchParams.set("page_size", "100");
  return fetchAllRampPages(fetchImpl, accessToken, url, "Ramp bills request");
}

export async function fetchDigitsEntries({
  accessToken,
  fromDate,
  toDate,
  entityId,
  fetchImpl = fetch
}) {
  const entries = [];
  let cursor;
  do {
    const url = addEntitySelector(
      new URL("https://connect.digits.com/v1/ledger/entries"),
      entityId
    );
    url.searchParams.set("occurredAfter", `${fromDate}T00:00:00Z`);
    url.searchParams.set("occurredBefore", `${toDate}T23:59:59Z`);
    url.searchParams.set("currencyCode", "USD");
    url.searchParams.set("limit", "100");
    if (cursor) url.searchParams.set("cursor", cursor);
    const body = await requestJson(fetchImpl, url, {
      headers: { authorization: `Bearer ${accessToken}` }
    }, "Digits ledger entries request");
    if (!Array.isArray(body.entryDetails)) throw new Error("Digits entries response is missing entryDetails.");
    entries.push(...body.entryDetails);
    cursor = body.next?.more ? body.next.cursor : undefined;
  } while (cursor);
  return entries;
}

async function fetchAllRampPages(fetchImpl, accessToken, startUrl, label) {
  const items = [];
  let url = startUrl;
  while (url) {
    const body = await requestJson(fetchImpl, url, {
      headers: { authorization: `Bearer ${accessToken}` }
    }, label);
    if (!Array.isArray(body.data)) throw new Error(`${label} response is missing data.`);
    items.push(...body.data);
    url = body.page?.next ? new URL(body.page.next) : null;
  }
  return items;
}

export async function fetchRampBalances({ accessToken, asOfDate, fetchImpl = fetch }) {
  const accountsUrl = new URL("https://api.ramp.com/developer/v1/banking/accounts");
  accountsUrl.searchParams.set("page_size", "100");
  let accounts;
  try {
    accounts = await fetchAllRampPages(
      fetchImpl,
      accessToken,
      accountsUrl,
      "Ramp banking accounts request"
    );
  } catch (error) {
    if (error.status !== 403) throw error;
    console.error("Ramp Treasury banking data is unavailable for this account (HTTP 403); continuing without Ramp balances.");
    return [];
  }
  return Promise.all(accounts.map(async account => {
    const balancesUrl = new URL(
      `https://api.ramp.com/developer/v1/banking/accounts/${encodeURIComponent(account.id)}/balance-history`
    );
    balancesUrl.searchParams.set("start_date", asOfDate);
    balancesUrl.searchParams.set("end_date", asOfDate);
    balancesUrl.searchParams.set("page_size", "2");
    const history = await fetchAllRampPages(
      fetchImpl,
      accessToken,
      balancesUrl,
      `Ramp balance request for ${account.name}`
    );
    return { account, balance: history.find(item => item.date === asOfDate) };
  }));
}

function parseMappings(value) {
  let mappings;
  try {
    mappings = JSON.parse(value);
  } catch {
    throw new Error("DIGITS_PUBLIC_CATEGORY_MAP must be valid JSON.");
  }
  for (const group of ["cash", "operating", "reserve"]) {
    if (!Array.isArray(mappings?.[group]) || !mappings[group].length ||
        mappings[group].some(id => typeof id !== "string" || !id)) {
      throw new Error(`DIGITS_PUBLIC_CATEGORY_MAP.${group} must be a non-empty string array.`);
    }
  }
  return mappings;
}

function flattenRows(rows, output = []) {
  for (const row of rows || []) {
    output.push(row);
    flattenRows(row.children, output);
  }
  return output;
}

export function normalizeBalances(balanceSheet, mappings) {
  const rows = flattenRows(balanceSheet.rows);
  const selected = new Set(Object.values(mappings).flat());
  const source = new Map();
  for (const row of rows) {
    const id = row.category?.id;
    if (!selected.has(id)) continue;
    const amount = row.total?.amount;
    if (!Number.isFinite(amount)) throw new Error(`Digits category ${id} has no numeric total.`);
    source.set(id, {
      label: row.label || id,
      amount: amount / 100
    });
  }

  const balances = {};
  for (const group of ["cash", "operating", "reserve"]) {
    balances[group] = {};
    for (const id of mappings[group]) {
      const match = source.get(id);
      if (!match) throw new Error(`Digits category ${id} was not present in the balance sheet.`);
      balances[group][match.label] = match.amount;
    }
  }
  return balances;
}

export function normalizeRampTransactions(transactions, approvalId) {
  return transactions.map(transaction => {
    const minorAmount = transaction.entity_amount?.value ?? transaction.amount;
    if (!Number.isFinite(minorAmount)) throw new Error(`Ramp transaction ${transaction.id} has no amount.`);
    const date = transaction.user_transaction_time || transaction.settlement_date ||
      transaction.accounting_date;
    if (!date || !transaction.merchant_name) {
      throw new Error(`Ramp transaction ${transaction.id} is incomplete.`);
    }
    return {
      date: date.slice(0, 10),
      merchant: transaction.merchant_name.slice(0, 200),
      category: (transaction.sk_category_name || "Uncategorized").slice(0, 200),
      amount: minorAmount / 100,
      source: "Ramp",
      approval_id: approvalId
    };
  });
}

export function normalizeRampBills(bills, approvalId) {
  return bills.map(bill => {
    const amount = bill.amount?.amount;
    const date = bill.paid_at || bill.issued_at || bill.accounting_date;
    const merchant = bill.vendor?.remote_name || bill.vendor?.remote_id;
    if (!Number.isFinite(amount) || !date || !merchant) {
      throw new Error(`Ramp bill ${bill.id} is incomplete.`);
    }
    const accountingSelection = bill.accounting_field_selections?.find(selection =>
      selection.type === "GL_ACCOUNT"
    );
    return {
      date: date.slice(0, 10),
      merchant: merchant.slice(0, 200),
      category: (accountingSelection?.display_name || bill.memo ||
        "Approved bill").slice(0, 200),
      amount: amount / 100,
      source: "Ramp",
      approval_id: approvalId
    };
  });
}

const DIGITS_EXPENSE_TYPES = new Set([
  "Expenses",
  "CostOfGoodsSold",
  "OtherExpenses"
]);

export function normalizeDigitsTransactions(entries, approvalId) {
  const byTransaction = new Map();
  for (const detail of entries) {
    if (!DIGITS_EXPENSE_TYPES.has(detail.entry?.category?.type)) continue;
    const key = detail.transactionId || detail.entry?.id;
    if (!key || byTransaction.has(key)) continue;
    const amount = detail.entry?.amount?.amount;
    if (!Number.isFinite(amount) || !detail.date) continue;
    byTransaction.set(key, {
      date: detail.date.slice(0, 10),
      merchant: (detail.entry?.counterparty?.name ||
        detail.entry?.description || "Unspecified merchant").slice(0, 200),
      category: (detail.entry?.category?.name || "Uncategorized").slice(0, 200),
      amount: amount / 100,
      source: "Digits",
      approval_id: approvalId
    });
  }
  return [...byTransaction.values()];
}

export function normalizeRampBalances(accountBalances) {
  const balances = {};
  for (const { account, balance } of accountBalances) {
    const amount = balance?.amount?.amount;
    if (!Number.isFinite(amount)) continue;
    const name = account.name || account.id;
    balances[`Ramp - ${name}`] = amount / (balance.amount.minor_unit_conversion_rate || 100);
  }
  return balances;
}

function transactionKey(transaction) {
  return [
    transaction.date,
    Math.abs(transaction.amount).toFixed(2),
    transaction.merchant.toLowerCase().replace(/[^a-z0-9]/g, "")
  ].join(":");
}

export function mergeTransactions(...sources) {
  const merged = [];
  const seen = new Set();
  for (const transaction of sources.flat().sort((a, b) =>
    b.date.localeCompare(a.date) ||
    a.source.localeCompare(b.source) ||
    a.merchant.localeCompare(b.merchant))) {
    const key = transactionKey(transaction);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(transaction);
  }
  return merged;
}

export async function generateSnapshot({
  asOfDate = required("AS_OF_DATE"),
  approvalId = required("FINANCIAL_APPROVAL_ID"),
  approvedBy = required("FINANCIAL_APPROVED_BY").split(",").map(value => value.trim()).filter(Boolean),
  role = required("FINANCIAL_APPROVAL_ROLE"),
  purpose = required("FINANCIAL_APPROVAL_PURPOSE"),
  publicationStatus = process.env.FINANCIAL_PUBLICATION_STATUS || "board-approved-public",
  lookbackDays = Number(process.env.FINANCIAL_LOOKBACK_DAYS || 90),
  fetchImpl = fetch
} = {}) {
  if (!ISO_DATE.test(asOfDate) || !Number.isFinite(Date.parse(`${asOfDate}T00:00:00Z`))) {
    throw new Error("AS_OF_DATE must use YYYY-MM-DD.");
  }
  if (!approvedBy.length) throw new Error("At least one FINANCIAL_APPROVED_BY value is required.");
  if (!["required-public-disclosure", "board-approved-public"].includes(publicationStatus)) {
    throw new Error("FINANCIAL_PUBLICATION_STATUS is not recognized.");
  }
  if (!Number.isInteger(lookbackDays) || lookbackDays < 1 || lookbackDays > 366) {
    throw new Error("FINANCIAL_LOOKBACK_DAYS must be between 1 and 366.");
  }
  const mappings = parseMappings(required("DIGITS_PUBLIC_CATEGORY_MAP"));
  const digitsToken = await getDigitsToken(fetchImpl);
  const rampToken = await getRampToken(fetchImpl);
  const fromDate = new Date(Date.parse(`${asOfDate}T00:00:00Z`) - lookbackDays * 86400000)
    .toISOString().slice(0, 10);
  const [balanceSheet, digitsEntries, rampTransactions, rampBills, rampBalances] = await Promise.all([
    fetchDigitsBalanceSheet({
      asOfDate,
      accessToken: digitsToken.access_token,
      entityId: process.env.DIGITS_ENTITY_ID,
      fetchImpl
    }),
    fetchDigitsEntries({
      accessToken: digitsToken.access_token,
      fromDate,
      toDate: asOfDate,
      entityId: process.env.DIGITS_ENTITY_ID,
      fetchImpl
    }),
    fetchRampTransactions({
      accessToken: rampToken.access_token,
      fromDate,
      toDate: asOfDate,
      fetchImpl
    }),
    fetchRampBills({
      accessToken: rampToken.access_token,
      fromDate,
      toDate: asOfDate,
      fetchImpl
    }),
    fetchRampBalances({
      accessToken: rampToken.access_token,
      asOfDate,
      fetchImpl
    })
  ]);
  const balances = normalizeBalances(balanceSheet, mappings);
  balances.cash = { ...balances.cash, ...normalizeRampBalances(rampBalances) };
  return {
    as_of_date: asOfDate,
    publication_status: publicationStatus,
    ...balances,
    transactions: mergeTransactions(
      normalizeDigitsTransactions(digitsEntries, approvalId),
      normalizeRampTransactions(rampTransactions, approvalId),
      normalizeRampBills(rampBills, approvalId)
    ),
    approvals: [{
      id: approvalId,
      date: asOfDate,
      approved_by: approvedBy,
      role,
      purpose
    }]
  };
}

const isMain = process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const output = process.argv[2] || "docs/financials_live.json";
  const snapshot = await generateSnapshot();
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`Generated ${output} with ${snapshot.transactions.length} approved Digits and Ramp transactions.`);
}
