# Operations runbook

## Normal release

1. Confirm both repositories are clean except intentional user content.
2. Run targeted tests, full repository tests, and Wrangler dry runs.
3. Push/merge only intended paths.
4. Dispatch the relevant reviewed release workflow.
5. Confirm staging readiness and functional smoke checks.
6. Approve production.
7. Wait for exact SHA checks.
8. Verify affected public endpoint and monitor logs.

## Retrieval/MCP incident

If MCP or chat search fails:

1. Check `rag.westminsterhoa.com/ready` and `mcp.westminsterhoa.com/ready`.
2. Check Portal `/ready`.
3. Determine failure layer: AI, Vectorize, portal index, Data Room, live events,
   or live weather.
4. Confirm fallback mode via `X-Assistant-Mode` and `X-Assistant-Fallback`.
5. If only Vectorize fails, lexical candidate/shard fallback must continue.
6. If Retrieval is unavailable, rollback only its Worker version; MCP and
   Portal bindings remain unchanged.
7. Re-run MCP `tools/list`, `search_hoa`, `get_public_document`, and `get_weather`.

## Data Room/OCR incident

1. Fix/restore source documents in Drive, never edit `shared-files` manually.
2. Re-run `sync-drive.yml`.
3. Inspect `search-cache.json` and generated `repo_index.json`.
4. If Vectorize failed, re-run `sync-vectorize.yml`; hash cache resumes.
5. Re-run Data Room release and range/preflight tests.
6. Confirm original file URLs are unchanged.

## Financial publication

1. Run `Discover Financial Sources` only when account/category IDs change.
2. Supply disclosure authority and date window to `Publish Financial Snapshot`.
3. Review generated `docs/financials_live.json`, transaction count, balances,
   status, and approval metadata.
4. Merge PR and run normal Portal release.
5. Verify MCP `get_public_financials` and chat grounding.

## Weather incident

1. Check `weather.westminsterhoa.com/ready`.
2. Check `/api/weather` for `{available:true}`.
3. Confirm `TEMPEST_TOKEN` exists on the Weather Worker.
4. Roll back Weather Worker only; do not rotate the token without authorization.
5. Verify widget `/` and MCP `get_weather`.

## Rollback

Use the prior immutable Worker version and redeploy at 100% for only the
affected Worker. Never rollback storage data or delete R2 objects as a rollback
step. After rollback, re-run its readiness, functional contract, and consumers.

## Checkly

Create the checks paused, then activate after release verification:

```sh
CHECKLY_API_KEY=... node ops/monitoring/import-checkly.mjs
CHECKLY_API_KEY=... node ops/monitoring/set-checkly-state.mjs --activate
```

Portal and Data Room Cloudflare Workers Builds must remain disabled. If either
`/ready` reports `version: "unknown"`, an unreviewed direct build has replaced
the reviewed release and blocks production acceptance.

## Operator handoff checklist

- Confirm access to GitHub org and Cloudflare account.
- Confirm environment reviewers and branch policies.
- Confirm current production SHAs for all Workers.
- Confirm `rag.westminsterhoa.com` and MCP readiness.
- Confirm current Vectorize cache and last sync.
- Confirm Checkly active.
- Confirm Portal and Data Room Cloudflare Workers Builds are disabled.
- Confirm Amazon access request/Alexa add-on status.
- Confirm no production secret is in source or session storage.
- Confirm remaining website content changes are separate from infrastructure.
