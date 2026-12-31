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
- Portal HTML receives a nonce-based Content Security Policy, one-year HSTS
  with subdomains, `frame-ancestors 'none'`, `X-Frame-Options: DENY`,
  `nosniff`, a strict referrer policy, and cross-origin opener isolation.
- The approved public-header baseline was rescanned with MDN HTTP Observatory
  on 2026-12-31: grade A+, 130/100, 12/12 tests passed.
- Production changes use the reviewed staging-to-production release workflow.

When changing frontend bundles or Zensical dependencies, verify the CSP in a
browser as part of release validation. The portal Worker replaces stale
nonces on inline scripts and styles so the response header and HTML always
match. Any framework-generated Shadow DOM stylesheet must retain a narrowly
scoped SHA-256 hash; do not restore broad `'unsafe-inline'` support.
