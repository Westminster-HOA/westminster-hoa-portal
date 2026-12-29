# Worker interface control document

## Portal

- Config: `wrangler.jsonc`, `wrangler.staging.jsonc`
- Inputs: HTTP browser/API requests
- Bindings: `ASSETS`, `RETRIEVAL`, `DATA_ROOM`, `DIRECTORY`, `ASSISTANT_USAGE`,
  `AI`
- Outputs: static site, `/api/chat`, `/health`, `/ready`
- Readiness requires assets, Data Room, Directory, and Retrieval.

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
- Output is password-gated and excluded from RAG/MCP.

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
