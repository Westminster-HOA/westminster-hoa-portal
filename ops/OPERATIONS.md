# HOA Worker operations

Production Worker names remain canonical. Staging uses a `-staging` suffix and
is reached only through `workers.dev` until an explicit review requires
otherwise.

## Release model

1. A pull request runs builds, tests, and Wrangler dry runs.
2. A manual release workflow deploys the same source release to staging.
3. Staging must pass `/ready` checks.
4. The `production` GitHub Environment waits for reviewer approval.
5. Cloudflare receives an immutable, tagged production version and deploys it
   at 100% after approval.
6. Production smoke checks verify each Worker.

The portal repository owns Portal, Directory, Forms, Events, Weather, Plat Map,
Retrieval, and the public MCP server.
The Data Room repository owns Data Room and its Drive synchronization.

## Fast content releases

Pushes to `main` that change only `docs/**` use the **Release Portal Content**
workflow. It builds and tests the portal, dry-runs its Worker configuration,
publishes only the portal version, and verifies the production `/ready`
endpoint. This workflow uses the unreviewed `content-production` environment;
it has no manual approval gate.

Changes outside `docs/**` do not use the fast path. They use the full **Release
Workers** workflow and require a manual `workflow_dispatch`, staging deployment,
and production promotion. A mixed push is classified as a full change so
backend files cannot accidentally bypass the full release process.

## Required GitHub Environment configuration

Create a `CLOUDFLARE_API_TOKEN` secret in the `staging` and `production`
environments of both repositories. Use an account-owned token with only the
Workers permissions required to upload/deploy these eight Workers and access the
three staging resources. Never store the token in source or chat.

The portal staging Workers also require one-time Cloudflare secrets:

- Directory Worker: `DIRECTORY_PASSWORD`, `ZOHO_CLIENT_ID`,
  `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_SHEET_WORKBOOK_ID`
- Weather Worker: `TEMPEST_TOKEN`
- Portal Worker: no external AI secret is required
- Plat Map Worker: `MAPBOX_PUBLIC_TOKEN`
- Forms Worker: `TURNSTILE_SECRET`, `ZOHO_FORMS_CLIENT_ID`,
  `ZOHO_FORMS_CLIENT_SECRET`, `ZOHO_FORMS_REFRESH_TOKEN`

Set these directly on the corresponding staging Workers with Wrangler secret
put; do not add them to GitHub or redeploy them on every release. Use
test/read-only Zoho credentials. Do not copy production credentials into
staging unless their upstream permissions are read-only and doing so is
explicitly approved.

Ask HOA uses the Cloudflare `AI` binding for optional synthesis and falls back
to deterministic, $0 public-site search when inference is unavailable or its
free daily allowance is exhausted. Alexa requests use `channel: "alexa"` and
receive plain speech without Markdown or URLs.

## Public financial snapshots

`Publish Financial Snapshot` is a manual workflow protected by the
`financial-publication` GitHub Environment. It supports both mandatory public
disclosure and separately board-approved releases. It reads the Digits balance sheet
and ledger entries plus Ramp banking balances, cleared and fully approved card
transactions, and approved paid bills. It creates a pull request containing
only the public snapshot; it never deploys directly.

Configure read-only credentials as environment secrets:

- `DIGITS_CLIENT_ID`, `DIGITS_CLIENT_SECRET`
- `RAMP_CLIENT_ID`, `RAMP_CLIENT_SECRET`

Configure the selected Digits entity and public category allowlist as
environment variables:

- `DIGITS_ENTITY_ID`
- `DIGITS_PUBLIC_CATEGORY_MAP`, a JSON object containing non-empty `cash`,
  `operating`, and `reserve` arrays of Digits category IDs

The Ramp application needs `transactions:read`, `treasury:read`,
`approvals:read`, and `bills:read`; the Digits service account needs only
`ledger:read`. A workflow run requires disclosure authority metadata and creates
`docs/financials_live.json` for normal PR review and release promotion.
Duplicate Ramp and Digits spending is removed before publication; all eligible
transactions within the approved lookback window are retained.

Run `Discover Financial Sources` once after credentials are configured. The
protected workflow records only Digits entity/category IDs and Ramp banking
account identifiers in the job summary. Use those non-secret identifiers to
set `DIGITS_ENTITY_ID` and `DIGITS_PUBLIC_CATEGORY_MAP`; never copy credentials
into the summary.

## Isolation

- Events staging uses KV namespace `0c795ce6f4ab4e448a548d6981bc6a00`.
- Data Room staging uses R2 bucket `westminster-hoa-data-staging`.
- Events staging has no cron trigger.
- Data Room staging has no custom domain or Drive synchronization.
- No staging Worker has a custom domain.
- Portal staging switches its Data Room, Events, Weather, and Plat Map frontend
  URLs to staging Workers automatically.

## Checkly

The configured nine API checks use approximately 900 runs/month:

- Seven portal-owned Worker readiness checks every six hours, plus Data Room and
  Retrieval coverage defined in the current as-code checks.
- Events contract once daily.
- Directory unauthorized-password contract once daily.
- Public MCP readiness every six hours.

This leaves 92% of the Checkly Hobby 10,000-run allowance available for retries,
manual validation, and future automation heartbeats. Scheduled browser checks
are intentionally not used.

Generate a Checkly API key after the account settles on Hobby. Set it only in
the current shell:

```sh
export CHECKLY_API_KEY=...
node ops/monitoring/import-checkly.mjs
```

The importer skips checks whose names already exist and creates new checks in a
paused state. After all six production `/ready` endpoints are deployed and pass
the production smoke test, activate them:

```sh
CHECKLY_API_KEY=... node ops/monitoring/set-checkly-state.mjs --activate
```

Checkly Hobby hard-stops at its included allowance and does not auto-upgrade.

For the complete topology and operator procedures, use
[ops/architecture](architecture/README.md). It supersedes earlier counts or
service inventories in this short operations overview.

## Maintenance

- Routine dependency and Zensical review: quarterly.
- Critical security issue: as soon as an affected dependency is identified.
- Major framework upgrade: dedicated staging review.
- Production-only deploys from `main`: disabled in favor of the reviewed release
  workflow.
- Portal and Data Room Cloudflare Workers Builds: disabled. A `/ready` response
  with `version: "unknown"` indicates an unreviewed direct deployment and blocks
  production acceptance.
- Drive sync: deploys only after it changes or when manually requested.

## Rollback

Use Cloudflare's prior Worker deployment or `wrangler rollback` for the
affected Worker. Re-run production smoke checks immediately. Do not roll back
Directory, Events, or Data Room storage data; rollback affects Worker code and
configuration only.
