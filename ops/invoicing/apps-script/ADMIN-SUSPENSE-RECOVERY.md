# Annual Invoice Suspense Recovery

This guide separates the simple administrator procedure from the technical details needed by an AI coding assistant or engineer.

The Treasurer's normal workflow is in
[`TREASURER-JOB-AID.md`](./TREASURER-JOB-AID.md). Do not ask a non-technical
Treasurer to follow the technical state-repair instructions in this document.

## Section 1: Administrator runbook

### What "in suspense" means

An invoice is in suspense when the system cannot prove that a step finished. This is a safety state, not a complete failure. The invoice is paused so it cannot be mailed or emailed twice.

Each invoice is processed separately. A problem with one invoice does not require repeating the other invoices in the batch.

### Information to collect

From the latest Apps Script run digest, record:

1. Invoice number, such as `INV-20270017`.
2. Apps Script state message.
3. PostGrid letter ID, if present.
4. Zoho invoice ID, if present.
5. Whether the resident has an email address.
6. Date and time of the run.

Do not include API keys, OAuth secrets, or Gmail authentication details in screenshots, tickets, or AI prompts.

### Decision table

| Situation | What it means | Action |
| --- | --- | --- |
| `completed: true` | This invoice is finished. | Do nothing. Do not replay it. |
| PostGrid is `ready`, `accepted`, `rendering`, `processing`, or has a letter ID | PostGrid accepted or is processing this request. | Resume the batch. Use the existing PostGrid letter; do not create another letter. |
| PostGrid is `entered_mail_stream` or `delivered` | Physical mail entered the mail stream. | Do not retry physical mail. Reconcile email separately if needed. |
| PostGrid is `failed` or `cancelled` and there is no mail-stream evidence | The physical-mail request did not send. | An administrator may retry only this invoice after confirming the failure in PostGrid. |
| No PostGrid letter ID and the response was lost | It is unclear whether PostGrid accepted the request. | Stop. Check PostGrid for the invoice number/description before any retry. |
| `emailStatus: sending` and no other evidence | The Gmail result is unknown. | Check Gmail Sent before retrying the email. |
| `emailStatus: rate_limited` | Gmail's daily quota stopped the send. | Wait for quota reset, then resume. The existing PostGrid letter is reused. |
| `emailStatus: skipped` with reason `Missing email recipient` | The resident is intentionally physical-mail-only. | No email action is required. Do not invent an email address. |

### Safe recovery procedure

1. Stop the current batch; do not repeatedly click Run.
2. Open the latest Apps Script digest.
3. Find the suspended invoice number and PostGrid letter ID.
4. Open PostGrid and search for that letter ID.
5. Match the invoice by PostGrid description/metadata and recipient address.
6. Use the decision table above.
7. If Gmail is involved, search Gmail Sent for the invoice number and verify whether an attachment was sent.
8. Resume the batch only after the existing record has been classified:
   - `accepted/ready`: complete the existing letter;
   - `failed/cancelled`: retry only that invoice;
   - `unknown/ambiguous`: leave in suspense and escalate;
   - `rate_limited`: wait for Gmail quota reset and resume.
9. Confirm the final state, PDF attachment, and PostGrid letter ID before closing the issue.

### Evidence to retain

Keep the following in the private Board Room evidence record:

- invoice number and lot;
- PostGrid letter ID and final status;
- whether the final rendered PDF was attached to Gmail;
- Gmail Sent result or `post_only`;
- timestamp and administrator performing the recovery;
- reason for retry, if any.

Do not store API keys, OAuth tokens, or resident data in public GitHub issues.

## Section 2: AI engineering handoff

Copy the block below into an AI engineering session when a run enters suspense. Replace bracketed values only.

```text
Investigate one annual HOA invoice in suspense. Do not send, create, recreate, or
delete anything until you establish the exact state.

Invoice number: [INV-2027XXXX]
Zoho invoice ID: [ID]
PostGrid letter ID: [ID or none]
Mode: [TEST or LIVE]
Run date/time: [timestamp]
Observed Apps Script state: [paste JSON state only, redacting secrets]
Observed error: [paste exact error]
Resident delivery method: [email_and_post or post_only]

Required invariants:
1. Each invoice has one persisted state key:
   annual_invoice_<MODE>_<zoho_invoice_id>
2. A PostGrid request may be retried only after a failure is confirmed.
3. Never recreate a letter when the request result is ambiguous.
4. Never replay a completed invoice.
5. Never resend physical mail for a letter already accepted or in the mail stream.
6. For Gmail rate limits, reuse the existing PostGrid letter and retry only Gmail.
7. Do not expose or write API keys, OAuth tokens, resident PII, or private IDs
   into public logs, GitHub issues, or committed fixtures.

First inspect the state and external evidence. Then report:
- current state;
- whether Gmail was sent;
- whether PostGrid accepted, failed, entered the mail stream, or is unknown;
- whether retry is safe;
- the smallest single-invoice recovery action.

If a code change is needed, add a focused regression test. Run the smallest
relevant test command before changing any production state.
```

### State fields an AI engineer should inspect

```text
invoiceId
invoiceNumber
customerId
mailStatus
mailReason
postGridLetterId
postGridStatus
postGridSendDate
postGridUpdatedAt
postGridImbStatus
emailStatus
emailReason
zohoSent
completed
```

Expected key format:

```text
annual_invoice_TEST_<zoho_invoice_id>
annual_invoice_LIVE_<zoho_invoice_id>
```

Important recovery values:

```text
mailStatus: creating  -> ambiguous if no letter ID; verify before retry
mailStatus: rendering -> existing letter; continue/recheck, do not recreate
mailStatus: ready     -> existing rendered PDF may be downloaded
emailStatus: sending  -> ambiguous Gmail outcome; verify Sent
emailStatus: rate_limited -> Gmail quota only; reuse PostGrid and retry email
emailStatus: sent     -> finished; do not send again
completed: true       -> finished; never replay
```

### Current source of truth

- Apps Script implementation: `ops/invoicing/apps-script/Code.gs`
- Operator documentation: `ops/invoicing/apps-script/README.md`
- Apps Script tests: `tests/invoicing-script.test.mjs`
- PDF generator: `ops/invoicing/generator/generate_batch.py`

### Minimum verification commands

Run from the repository root:

```bash
node --test tests/invoicing-script.test.mjs
python3 -m unittest tests/invoice-generator.test.py
```

Deploy Apps Script only after tests pass:

```bash
cd ops/invoicing/apps-script
npx --yes @google/clasp push --force
```

### Gmail quota behavior

When Apps Script throws:

```text
Service invoked too many times for one day: email.
```

the workflow records:

```text
emailStatus: rate_limited
emailReason: Gmail daily send quota reached; safe to retry later
mailStatus: ready
```

The PostGrid letter is preserved. Resume after the Gmail quota resets; only the email step is retried. Do not create another PostGrid letter.

If the quota error occurred before this safeguard was deployed and one invoice
was left at `emailStatus: sending`, run:

```text
recoverAnnualTestGmailQuotaSuspense
```

For a LIVE run, the equivalent administrator function is:

```text
recoverAnnualProductionGmailQuotaSuspense
```

Call this function only when the execution log contains the exact Gmail daily
quota exception:

```text
Service invoked too many times for one day: email.
```

The recovery function intentionally does not request Gmail-read permission.
Because the quota exception confirms Gmail did not accept the send:

- If the existing PostGrid letter is ready, it marks only the email step as
  `rate_limited`, allowing a later email-only retry.
- If the mail step is not ready or no PostGrid letter ID exists, it leaves the
  invoice suspended for manual review.
