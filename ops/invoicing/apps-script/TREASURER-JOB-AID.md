# Annual Assessment Invoice Checklist

Use this checklist once each year. It is intentionally short. If a screen shows
an error or a result you do not understand, stop and give the administrator the
issue number, invoice number, and the exact message.

## Before you begin

Have these ready:

- The Board-approved annual values in
  [`TREASURER-ANNUAL-INPUT.md`](./TREASURER-ANNUAL-INPUT.md).
- The signed Board approval or meeting reference.
- Access to Zoho Invoice, the private Board Room folder, Gmail, and Apps Script.
- The expected number of assessed LOTs.

## Step 1: Review the annual input sheet

Open `TREASURER-ANNUAL-INPUT.md`.

1. Replace every **TODO** item.
2. Confirm the year, amount, invoice date, due date, and approval reference.
3. Confirm the return address and member-notice text.
4. Do not edit credentials or API keys.
5. Ask the administrator to load the reviewed values into Apps Script.

## Step 2: Confirm the Zoho drafts

In Zoho Invoice:

1. Confirm the expected number of annual assessment drafts exists.
2. Confirm every LOT appears once.
3. Confirm every draft is dated correctly, totals the approved amount, and is
   still a draft.
4. Stop if any LOT, name, address, amount, date, or email looks wrong.

## Step 3: Prepare the invoice PDFs

1. Run `exportAnnualBatchManifest` in Apps Script.
2. Open the private manifest email and download the attached JSON file.
3. Upload the manifest to the private annual Manifest location.
4. The administrator generates the 79 resident PDFs and uploads them to
   `Generated PDFs`.
5. Spot-check one normal household, one two-person household, one corporate
   owner, and one resident without email.

For each sample, confirm:

- the correct name and address;
- the correct invoice and LOT number;
- one page;
- readable QR code;
- dashed cut line and detachable bottom portion;
- "Please include lot number … in the memo field" for both Zelle and check.

## Step 4: Confirm preflight

Run `runAnnualBatchPreflight`.

Continue only when the result shows:

- all expected drafts are found;
- `readyCount` equals `draftCount`;
- `needsReviewCount` is `0`;
- `emailQuotaRemaining` is enough for the planned email recipients plus one
  administrator digest.

Stop for any missing PDF, address, LOT, household name, or unexpected quota
result.

## Step 5: Complete the test batch

1. Ask the administrator to run `resetAnnualTestRunState`.
2. Run `queueAnnualTestBatch` in chunks until `remaining` is `0`.
3. Wait for the run digest.
4. Run `completeAnnualTestBatch` in chunks until `remaining` is `0`.
5. Confirm the digest has no `Needs review` items.

The test emails go only to the configured test recipient. Residents should not
receive test email.

## Step 6: Review one complete result

Confirm:

- the correct PostGrid letter exists;
- the emailed PDF is the PostGrid-rendered PDF;
- the individualized resident/Lot values are correct;
- the email has the HOA Board sender, logo, amount, due date, and LOT;
- the post-only resident is mailed but not emailed.

## Step 7: Approve production

Do not begin production without:

- a written Board approval;
- the approved resident count;
- a zero-review preflight;
- enough email quota;
- agreement on the production date;
- an administrator present.

## Step 8: Run production

The administrator performs the live execution:

1. `queueAnnualProductionBatch`
2. `completeAnnualProductionBatch`
3. Review each digest before the next run.

After completion, retain the private evidence and run
`reconcileAnnualMailStatus`.

## If something goes wrong

Do not click Run repeatedly and do not delete Script Properties.

Stop and give the administrator:

- invoice number;
- LOT;
- PostGrid letter ID, if shown;
- exact error text;
- time of the run.

Use [`ADMIN-SUSPENSE-RECOVERY.md`](./ADMIN-SUSPENSE-RECOVERY.md) for the
technical recovery procedure.
