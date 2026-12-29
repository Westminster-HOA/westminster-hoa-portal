import assert from "node:assert/strict";
import test from "node:test";
import {
  mergeTransactions,
  normalizeBalances,
  normalizeDigitsTransactions,
  normalizeRampBalances,
  normalizeRampBills,
  normalizeRampTransactions
} from "../ops/scripts/generate-financial-snapshot.mjs";

test("normalizes only explicitly allowlisted Digits balance categories", () => {
  const balances = normalizeBalances({
    rows: [
      { label: "Assets", total: { amount: 99900 }, children: [
        { label: "Operating Checking", total: { amount: 125000 }, category: { id: "cash-1" } },
        { label: "Operating Fund", total: { amount: 800000 }, category: { id: "op-1" } },
        { label: "Reserve", total: { amount: 600000 }, category: { id: "reserve-1" } },
        { label: "Private account", total: { amount: 700000 }, category: { id: "private" } }
      ] }
    ]
  }, {
    cash: ["cash-1"],
    operating: ["op-1"],
    reserve: ["reserve-1"]
  });
  assert.deepEqual(balances, {
    cash: { "Operating Checking": 1250 },
    operating: { "Operating Fund": 8000 },
    reserve: { Reserve: 6000 }
  });
});

test("rejects a missing allowlisted Digits category instead of publishing partial balances", () => {
  assert.throws(() => normalizeBalances({ rows: [] }, {
    cash: ["cash-1"],
    operating: ["op-1"],
    reserve: ["reserve-1"]
  }), /was not present/);
});

test("normalizes Digits expense entries and ignores balancing bank entries", () => {
  assert.deepEqual(normalizeDigitsTransactions([
    {
      transactionId: "tx-1",
      date: "2026-12-12T00:00:00Z",
      entry: {
        amount: { amount: 4265 },
        description: "Hosting",
        category: { type: "Expenses", name: "Cloud services" },
        counterparty: { name: "Cloudflare" }
      }
    },
    {
      transactionId: "tx-1",
      date: "2026-12-12T00:00:00Z",
      entry: {
        amount: { amount: 4265 },
        category: { type: "Assets", name: "Checking" }
      }
    }
  ], "approval-1"), [{
    date: "2026-12-12",
    merchant: "Cloudflare",
    category: "Cloud services",
    amount: 42.65,
    source: "Digits",
    approval_id: "approval-1"
  }]);
});

test("normalizes Ramp transactions and banking balances", () => {
  const transaction = {
    id: "transaction-1",
    user_transaction_time: "2026-12-12T14:00:00Z",
    merchant_name: "Cloudflare",
    sk_category_name: "Cloud computing",
    entity_amount: { value: 4265, currency: "USD" }
  };
  assert.deepEqual(normalizeRampTransactions([transaction], "approval-1"), [{
    date: "2026-12-12",
    merchant: "Cloudflare",
    category: "Cloud computing",
    amount: 42.65,
    source: "Ramp",
    approval_id: "approval-1"
  }]);
  assert.deepEqual(normalizeRampBalances([{
    account: { id: "account-1", name: "Reserve" },
    balance: {
      date: "2026-12-12",
      amount: { amount: 500000, currency_code: "USD", minor_unit_conversion_rate: 100 }
    }
  }]), { "Ramp - Reserve": 5000 });
});

test("normalizes approved paid Ramp bills without exposing invoice links", () => {
  const bill = {
    id: "bill-1",
    paid_at: "2026-12-12T14:00:00Z",
    vendor: { remote_name: "Landscaper" },
    memo: "December service",
    amount: { amount: 125000 },
    invoice_urls: ["https://private.example/invoice.pdf"]
  };
  assert.deepEqual(normalizeRampBills([bill], "approval-1"), [{
    date: "2026-12-12",
    merchant: "Landscaper",
    category: "December service",
    amount: 1250,
    source: "Ramp",
    approval_id: "approval-1"
  }]);
});

test("merges Digits and Ramp transactions and removes exact source duplicates", () => {
  const digits = [{
    date: "2026-12-12",
    merchant: "Cloudflare, Inc.",
    category: "Cloud services",
    amount: 42.65,
    source: "Digits",
    approval_id: "approval-1"
  }];
  const ramp = [{
    ...digits[0],
    merchant: "Cloudflare Inc",
    category: "Cloud computing",
    source: "Ramp"
  }, {
    ...digits[0],
    merchant: "Other",
    amount: 10,
    source: "Ramp"
  }];
  assert.equal(mergeTransactions(digits, ramp).length, 2);
  assert.equal(mergeTransactions(digits, ramp)[0].source, "Digits");
});
