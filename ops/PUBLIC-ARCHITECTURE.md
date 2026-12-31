# Public architecture overview

The portal publishes approved public HOA information through a static site and
Cloudflare Workers. Detailed interfaces, release procedures, incident
runbooks, resource-level controls, and security implementation notes are
maintained in the private `Westminster-HOA/westminster-hoa-operations`
repository.

## Public services

- Website and approved resident workflows
- Password-gated Resident Directory
- Public Data Room
- Read-only public MCP service
- Search, events, weather, and plat map services

## Trust boundaries

- Resident Directory records, form submissions, provider credentials, and
  authentication tokens are never published through search or MCP.
- Only approved public Data Room documents and the authorized financial
  snapshot enter public search indexes.
- The public MCP service remains read-only and requires OAuth only when Alexa
  credentials are activated.
- Staging deployments use isolated resources and no public custom domains.

## Security controls

- Turnstile protects public form submissions.
- CORS, origin validation, short-lived sessions, and atomic rate limits protect
  resident workflows.
- OAuth authorization uses PKCE, signed consent binding, and single-use codes.
- Logs are structured and redact credentials, tokens, request bodies, resident
  data, and upstream provider messages.
- Production changes use the reviewed staging-to-production release workflow.
