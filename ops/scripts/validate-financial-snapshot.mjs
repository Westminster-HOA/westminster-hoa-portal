import fs from "node:fs";

const file = process.argv[2];
if (!file) throw new Error("Usage: validate-financial-snapshot.mjs <financials_live.json>");
const snapshot = JSON.parse(fs.readFileSync(file, "utf8"));
const fail = message => { throw new Error(message); };
if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) fail("Snapshot must be an object.");
if (!Number.isFinite(Date.parse(snapshot.as_of_date))) fail("Snapshot has an invalid as_of_date.");
if (snapshot.publication_status !== "board-approved-public") fail("Snapshot is not approved for public publication.");
for (const key of ["cash", "operating", "reserve"]) {
  if (!snapshot[key] || typeof snapshot[key] !== "object" || Array.isArray(snapshot[key])) fail(`Snapshot ${key} must be an object.`);
  if (Object.values(snapshot[key]).some(value => !Number.isFinite(value))) fail(`Snapshot ${key} contains a non-numeric value.`);
}
if (!Array.isArray(snapshot.transactions) || snapshot.transactions.length > 100) fail("Snapshot transactions are invalid.");
if (!Array.isArray(snapshot.approvals) || snapshot.approvals.length > 100) fail("Snapshot approvals are invalid.");
const approvalIds = new Set(snapshot.approvals.map(approval => approval.id));
for (const transaction of snapshot.transactions) {
  for (const key of ["date", "merchant", "category", "amount", "source", "approval_id"]) {
    if (!(key in transaction)) fail(`Transaction is missing ${key}.`);
  }
  if (!Number.isFinite(transaction.amount) || !["Digits", "Ramp"].includes(transaction.source)) fail("Transaction has invalid amount/source.");
  if (transaction.approval_id && !approvalIds.has(transaction.approval_id)) fail("Transaction references an unknown approval.");
}
for (const approval of snapshot.approvals) {
  if (!approval.id || !approval.date || !Array.isArray(approval.approved_by) || !approval.approved_by.length) {
    fail("Approval is incomplete.");
  }
}
console.log(`Validated public financial snapshot dated ${snapshot.as_of_date}.`);
