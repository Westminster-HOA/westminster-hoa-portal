# Worker interface control document

## Portal

- Config: `wrangler.jsonc`, `wrangler.staging.jsonc`
- Inputs: HTTP browser/API requests
- Bindings: `ASSETS`, `RETRIEVAL`, `DATA_ROOM`, `DIRECTORY`, `ASSISTANT_USAGE`,
  `AI`, `FORMS`
- Outputs: static site, `/api/chat`, `/health`, `/ready`
- Readiness requires assets, Data Room, Directory, and Retrieval.
- Readiness response:
  `{ service, environment, version, status, checks }`; `version` must equal the
  reviewed release SHA.
- `/api/chat` returns synthesized `ai`, authoritative financial `aggregation`,
  or deterministic `search` mode through `X-Assistant-Mode`. AI quota
  exhaustion remains HTTP 200 and sets `X-Assistant-Mode: search` plus
  `X-Assistant-Fallback: budget`.

## Retrieval

- Config: `workers/retrieval/wrangler*.jsonc`
- Inputs: private service-binding `POST /search`; OIDC-verified `POST /sync`
- Search body: `{ query, limit?, profile: "chat"|"mcp", portalOrigin? }`
- Search output: `{ query, terms?, results[] }`
- Result fields: `title`, `url`, `text`, `source`, `score`
- Bindings: `AI`, `VECTORIZE`, `PORTAL`, `DATA_ROOM`, `EVENTS`, `WEATHER`
- `/sync` accepts only GitHub Actions OIDC for
  `Westminster-HOA/westminster-hoa-data-room`, `main`, workflow name
  `Sync Data Room Vector Search`, audience `westminster-vectorize`.
- Production health: `https://rag.westminsterhoa.com/ready`
- `/sync` accepts either a raw array of at most four chunk objects for upsert or
  `{ deleteIds: string[] }` for deletion; mixed requests are not accepted.

## Public MCP

- Config: `workers/mcp/wrangler*.jsonc`
- Protocol: Streamable HTTP, MCP `2025-11-25`
- Public endpoint: `https://mcp.westminsterhoa.com/mcp`
- Tools:
  - `search_hoa`
  - `get_public_document`
  - `list_documents`
  - `get_public_financials`
  - `list_public_events`
  - `get_weather`
  - `list_public_capabilities`
- `get_public_document` accepts `{ "url": "<canonical Data Room URL>" }`.
- Bindings: `RETRIEVAL`, `PORTAL`, `DATA_ROOM`, `EVENTS`, `WEATHER`,
  `OAUTH_CODES`
- OAuth is dormant until Alexa client secrets/redirect URIs are configured.
- When enabled, unauthenticated MCP requests return `401` without a
  `WWW-Authenticate` header as required by Alexa's current toolkit.

## Data Room

- Config: data-room repository `wrangler*.jsonc`
- Inputs: GET/HEAD/OPTIONS static and R2 document requests
- Bindings: `ASSETS`, `ARCHIVE`
- Published interfaces: `files_manifest.json`, `repo_index.json`,
  `search-index/candidates.json`, `search-index/<first-char>.json`,
  `search-index/chunks/<id>.json`, `search-index/documents.json`
- Original files are unchanged; extracted text is generated separately.

## Directory

- Bindings/secrets: `DIRECTORY_PASSWORD`, Zoho OAuth credentials, KV rate
  limiter.
- Authentication: short-lived HttpOnly/Secure/SameSite=Strict signed cookie.
- Production CORS accepts the apex site, `www` site, and the preview Worker
  origin; unrelated origins are rejected.
- Output is password-gated and excluded from RAG/MCP.

## Forms

- Config: `workers/forms/wrangler*.jsonc`
- Inputs: `POST /api/resident-listing`, `POST /api/acc-request`
- Owns Turnstile verification, Zoho Forms OAuth, file uploads, validation, and
  request-to-form field mapping.
- Bindings/secrets: `TURNSTILE_SECRET`, `ZOHO_FORMS_CLIENT_ID`,
  `ZOHO_FORMS_CLIENT_SECRET`, `ZOHO_FORMS_REFRESH_TOKEN`
- Production is reached through the Portal's private service binding, with no
  public custom domain.
- The Portal preserves the public API paths and does not contain form business
  logic or Zoho/Turnstile credentials.

## Events

- `GET /api/events`
- KV-cached normalized public event feed.
- CORS restricted to canonical production and staging origins.

## Weather

- `GET /` for the HTML widget.
- `GET /api/weather` for structured Tempest observations and seven-day forecast.
- Both paths share one server-side `fetchTempestWeather` helper and 120-second
  cache policy.

## Plat Map

- Public iframe viewer only.
- No resident data or write operations.
