# Annual HOA Invoicing

This is the manual, once-yearly Google Apps Script project for the Westminster HOA
assessment batch. It intentionally has no Checkly check, heartbeat, daily trigger,
or recurring API-contract monitor.

The non-technical operator procedure is in
[`TREASURER-JOB-AID.md`](TREASURER-JOB-AID.md). The one annual values document
the Treasurer reviews is
[`TREASURER-ANNUAL-INPUT.md`](TREASURER-ANNUAL-INPUT.md).

## Annual sequence

For a failed, ambiguous, or quota-limited invoice, use
[`ADMIN-SUSPENSE-RECOVERY.md`](./ADMIN-SUSPENSE-RECOVERY.md). It provides a
human-readable administrator runbook followed by a copy/paste AI engineering
handoff with the persisted state fields and no-replay safeguards.

1. Confirm the board-approved amount, due date, notice window, Georgia
   registration, and return mailing address.
2. Configure each customer's annual recurring profile, or import the profiles
   in bulk, to generate the assessment on the same annual billing date. Keep
   Zoho set to **Create Invoices as Drafts** and disable **Send email
   notifications when invoices are created as drafts**. Apps Script detects
   the resulting drafts by billing date; it does not poll continuously.
3. Save all credentials and annual values in **Apps Script → Project Settings →
   Script Properties**.
4. Set `POSTGRID_API_KEY` to a `test_sk_` key. Create one test draft for the
   selected customer and set `TEST_INVOICE_NUMBER` to its invoice number.
5. Run `exportRedactedZohoFieldSample`. Review the redacted JSON attachment
   against the PostGrid template and supplied invoice mockup.
6. Update the Zoho/PostGrid field mapping and mockup placeholders from the
   reviewed sample, then run `runAnnualPreflight`.
7. Run `runAnnualTestInvoice`. Apps Script creates the PostGrid letter first,
   waits for its `ready` status, downloads the final rendered PDF, and attaches
   that exact mailed version to Gmail. Compare the emailed attachment with the
   PostGrid preview.
8. Run `exportAnnualBatchManifest`. Download its private JSON file and generate
   one PDF per resident with `ops/invoicing/generator/generate_batch.py`. Upload
   the generated files, without renaming, to `ANNUAL_PDF_DRIVE_FOLDER_ID`.
9. Run `runAnnualBatchPreflight`.
   Review `emailQuotaRemaining` before any queue or completion run. Google
   Workspace accounts receive a larger recipient quota than consumer accounts;
   do not infer the account tier from a historical error. If the remaining
   value is smaller than the selected email recipients plus one digest message,
   wait for reset instead of starting the run.
10. For the test batch, run `queueAnnualTestBatch` first. This queues every
    individualized PDF with PostGrid in test mode without waiting for rendering.
11. Run `completeAnnualTestBatch`. It resumes from persisted PostGrid letter IDs,
    waits for final PDFs, and sends them to the configured test recipient.
12. After Zoho generates the annual draft batch, verify the expected customer
   count and review the draft list for the configured `ANNUAL_BILLING_DATE`.
13. Switch to the `live_sk_` key, set `ANNUAL_RUN_APPROVED` to `YES`, and store
   the board/approval reference in `GOVERNANCE_REFERENCE`.
14. Run `queueAnnualProductionBatch`. Repeat in the same controlled window until
    `remaining` is zero.
15. Run `completeAnnualProductionBatch`. Repeat in the same controlled window
    until `remaining` is zero.
16. Review the administrator digest and reconcile any `Needs review` item
   before rerunning.
17. After PostGrid has processed the batch, run `reconcileAnnualMailStatus`
    once. It records each letter's latest status, send date, updated time, and
    IMB/mail-stream status, writes the evidence back to hidden Zoho customer/
    CRM-synced contact custom fields, and emails only an administrator evidence
    summary. Nothing in this
    reconciliation is sent to the homeowner/member.

## Required Script Properties

| Property | Purpose |
| --- | --- |
| `ZOHO_CLIENT_ID` | Zoho OAuth client ID |
| `ZOHO_CLIENT_SECRET` | Zoho OAuth secret |
| `ZOHO_REFRESH_TOKEN` | Zoho refresh token |
| `ZOHO_ORG_ID` | Zoho Invoice organization ID |
| `POSTGRID_API_KEY` | `test_sk_` or `live_sk_` key |
| `POSTGRID_TEMPLATE_ID` | Approved PostGrid template ID |
| `POSTGRID_CUSTOMER_LETTER_ID_FIELD` | Hidden Zoho customer field label for the latest `letter_...` ID |
| `POSTGRID_CUSTOMER_MAIL_STATUS_FIELD` | Hidden Zoho customer field for the latest PostGrid status |
| `POSTGRID_CUSTOMER_UPDATED_AT_FIELD` | Hidden Zoho customer field for the latest status timestamp |
| `POSTGRID_CUSTOMER_SEND_DATE_FIELD` | Hidden Zoho customer field for the latest send date |
| `POSTGRID_CUSTOMER_IMB_STATUS_FIELD` | Hidden Zoho customer field for latest mail-stream tracking |
| `ANNUAL_BILLING_DATE` | Invoice date in `YYYY-MM-DD` format |
| `HOA_ADDRESS_LINE1` | Return street/PO box |
| `HOA_CITY` | Return city |
| `HOA_STATE` | Two-letter state |
| `HOA_ZIP` | Return ZIP code |

Optional properties include `ADMIN_EMAIL`, `TEST_RECIPIENT_EMAIL`,
`TEST_INVOICE_NUMBER`, `HOA_NAME`, `ANNUAL_ASSESSMENT_AMOUNT`,
`PRIOR_YEAR_ASSESSMENT_AMOUNT`, `POSTGRID_COLOR_PRINT`,
`ANNUAL_RUN_APPROVED`, `GOVERNANCE_REFERENCE`, `TEST_PDF_DRIVE_FILE_ID`,
`ANNUAL_PDF_DRIVE_FOLDER_ID`, `ANNUAL_PDF_MANIFEST_DRIVE_FOLDER_ID`,
`RESERVE_COMMUNICATION_DATE`,
`EMAIL_LOGO_DRIVE_FILE_ID`, `EMAIL_FROM_NAME`, `LOT_NUMBER_FIELD`, and
`BATCH_CHUNK_SIZE` (defaults to 20).
Apps Script intentionally uses read-only Drive scope. The Board/Treasurer
creates the private annual folder structure and supplies explicit
`ANNUAL_PDF_DRIVE_FOLDER_ID` and `ANNUAL_PDF_MANIFEST_DRIVE_FOLDER_ID` values.
The manifest is emailed privately for controlled upload to the Manifest folder.
When `TEST_PDF_DRIVE_FILE_ID` is set, test mode sends that approved frozen PDF
to PostGrid as its source, waits for PostGrid's final addressed rendering, and
attaches that same final PostGrid PDF to Gmail.
For a batch, `ANNUAL_PDF_DRIVE_FOLDER_ID` takes precedence and must contain
files named `Westminster_HOA_Invoice_<invoice-number>.pdf`.
`ANNUAL_PDF_MANIFEST_DRIVE_FOLDER_ID` identifies the private location used to
hold the exported manifest after the operator uploads the emailed attachment.
`EMAIL_LOGO_DRIVE_FILE_ID` embeds the private Drive logo in the cover email.
The sender display name defaults to `HOA Board of Directors` and can be changed
with `EMAIL_FROM_NAME`. `LOT_NUMBER_FIELD` defaults to the Zoho customer field
label `LOT`.

## Supported PostGrid merge variables

`invoice_number`, `invoice_id`, `date`, `due_date`, `assessment_period`,
`customer_name`, `property_address`, `city_state_zip`, `lot_number`,
`line_items_html`, `prior_year_rate`, `adjustment`, `adjustment_percentage`,
`annual_assessment`, `prior_balance`, `total`, `amount_due`, `invoice_url`,
`hoa_name`, `hoa_address`, `hoa_address_line1`, `hoa_city`, `hoa_state`, and
`hoa_zip`.

`exportRedactedZohoFieldSample` intentionally removes resident identity and
contact values while preserving the Zoho response shape. Use it to correct the
mockup and mapping; do not copy raw invoice JSON into GitHub, AI context, logs,
or a shared document.

## Safety model

- The production run requires explicit approval properties.
- The script locks concurrent runs.
- Queueing and completion are separate phases for the test batch, preventing
  slow PostGrid rendering from delaying the acceptance of the remaining work.
- Every operation is keyed by Zoho invoice ID and resumed from persisted state.
- Script Properties store a per-invoice state ledger.
- The initial PostGrid `letter_...` ID proves request acceptance.
- `reconcileAnnualMailStatus` provides later evidence of
  `processed_for_delivery` / `entered_mail_stream` / `delivered` status without
  a webhook or recurring monitor.
- Acceptance evidence is written immediately to the Zoho customer/contact. Later
  reconciliation writes the PostGrid status, timestamps, and IMB/mail-stream
  evidence to the same hidden customer fields so CRM-synced resident accounts
  retain the latest delivery evidence.
- Before Gmail or PostGrid is called, the side effect is marked as in progress.
  An interrupted request is treated as ambiguous and is not automatically
  replayed.
- Live-mode invoices are marked sent in Zoho only after required email/mail steps.
- Test mode never marks Zoho invoices sent.
- Unresolved PostGrid merge variables block the invoice.
- No resident data is written to public logs or this repository.
