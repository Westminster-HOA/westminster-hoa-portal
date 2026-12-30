# Pipeline interface control document

## Worker release

Workflow: `.github/workflows/release-workers.yml`

Order:

1. Install and test Events, MCP, and Retrieval packages.
2. Build and dry-run all production/staging configs.
3. Deploy staging: Directory, Events, Weather, Plat Map, Retrieval, MCP, Portal.
4. Smoke test every staged service.
5. Require `production` Environment approval.
6. Upload immutable versions for all eight portal-owned Workers.
7. Deploy all uploaded versions.
8. Verify exact SHA in every `/ready` response.

Release tags include SHA, run ID, and run attempt to remain safe on reruns.

## Data Room release

Workflow: data-room `.github/workflows/release-data-room.yml`

It validates, deploys isolated staging, checks readiness/range/preflight, waits
for production approval, uploads/promotes an immutable version, and verifies
production readiness.

## Drive synchronization

Workflow: data-room `.github/workflows/sync-drive.yml`

Runs daily at 08:00 UTC or manually. It mirrors the approved public Drive
folder, records Drive modification times, uploads >25 MiB objects to immutable
R2 keys, rebuilds manifests/indexes, commits changed generated files, and
triggers reviewed Data Room release plus Vectorize synchronization.

## OCR and search assets

`build-search-index.mjs` produces a hash cache and extracted chunk text.
`build-search-assets.mjs` produces:

- `repo_index.json`
- 37 lexical term shards
- per-chunk JSON
- compact candidate index
- document/chunk map

Only changed hashes are extracted again.

## Vectorize synchronization

Workflow: data-room `.github/workflows/sync-vectorize.yml`

- Uses GitHub Actions OIDC; no long-lived Cloudflare AI token.
- Embeds changed chunks through the Retrieval Worker's Workers AI binding.
- Upserts IDs, vectors, title, URL, method, hash, and excerpt metadata.
- Deletes stale IDs.
- Saves `vector-cache.json` after batches so interrupted runs resume.
- Protected by the production GitHub Environment.

## Financial publication

Workflow: `.github/workflows/publish-financial-snapshot.yml`

- Inputs declare mandatory-public or board-approved authority.
- Digits: balance sheet and ledger entries.
- Ramp: approved transactions and paid bills.
- Ramp Treasury balances are optional when unavailable.
- Duplicates are removed.
- Validator runs before a branch/PR candidate is created.
- Normal portal release is still required before public availability.

## Alexa add-on

The add-on package is prebuilt at `ops/alexa-addon/addon-package/addon.json`.
All required PNG and carousel URLs are served from `/alexa/`.
Amazon client registration, CLI authentication, simulator test, and
certification are blocked until AWS approval.
