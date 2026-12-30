# Security, bindings, and secrets

## Public vs private boundary

Public:

- Website pages/assets
- Data Room files
- Financial snapshot after publication workflow
- MCP read-only tools
- Events and weather
- RAG retrieval results

Private/not exported:

- Resident directory data
- Digits/Ramp credentials and raw provider responses
- Zoho credentials and tokens
- Tempest API token
- Cloudflare/GitHub release tokens
- Alexa OAuth client secret and authorization codes
- GitHub OIDC signing material

## Secret ownership

| Secret | Owner | Location |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | each repository release | GitHub staging/production environment |
| `DIRECTORY_PASSWORD` | Directory Worker | Cloudflare secret |
| Zoho OAuth set | Directory Worker | Cloudflare secret |
| `TEMPEST_TOKEN` | Weather Worker | Cloudflare secret |
| Digits client credentials | financial-publication environment | GitHub environment secret |
| Ramp client credentials | financial-publication environment | GitHub environment secret |
| Google Drive OAuth set | Data Room sync | GitHub repository secret |
| R2 S3 credentials | Data Room sync | GitHub repository secret |
| Alexa client secret | MCP Worker after AWS approval | Cloudflare secret |
| Alexa redirect URIs/client ID | MCP Worker after AWS approval | Cloudflare secret/var |

Never copy a production credential into source, logs, PR descriptions, MCP
tool responses, or browser storage.

## Authentication controls

- Directory: 15-minute signed HttpOnly cookie, advisory KV rate limits, allowed
  production origins.
- MCP: public read-only while dormant; when Alexa credentials exist, Bearer
  OAuth 2.1 authorization code + PKCE and client-credentials tokens are enabled.
- Alexa OAuth: authorization codes expire in 300 seconds; access tokens expire
  in 3,600 seconds.
- RAG sync: GitHub OIDC JWT validation pins repository, branch, workflow, event,
  audience, expiration, and signing key.

## Caching and free-tier limits

- Portal AI: 500 AI requests/day, 10/minute/client; deterministic fallback.
- Staging AI: 50/day, 5/minute/client.
- Workers AI never uses a paid fallback provider.
- MCP search response cache: 300 seconds.
- Search assets: 300-second index/cache policy; chunks: one-day edge cache with
  seven-day stale fallback.
- Checkly target: approximately 1,020 API runs/month, below 10,000.

## Quota-control interpretation

AI and Directory counters currently use KV read-then-write reservation. They
are bounded best-effort free-tier controls, not linearizable distributed locks.
The AI path fails closed to deterministic search when counters indicate quota
exhaustion; concurrent-request races must be considered before describing the
controls as a hard distributed quota.

## Security review checklist

- No secrets in newly generated OCR text; credential-like strings are redacted.
- Complete published OCR/index corpus passed the credential-pattern scan.
- No private Directory data in Retrieval or MCP bindings.
- No OAuth token in query strings.
- No write/payment/approval tools in MCP.
- No staging custom domain.
- No paid provider fallback.
