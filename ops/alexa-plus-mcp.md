# Alexa+ public MCP add-on

The Alexa integration target is an Alexa+ MCP add-on connected to the
`westminster-hoa-mcp` Streamable HTTP endpoint. It is not a legacy Alexa Skills
Kit Lambda custom skill.

## Endpoint

- Development: `https://westminster-hoa-mcp-staging.westminster-hoa.workers.dev/mcp`
- Production target: `https://mcp.westminsterhoa.com/mcp`

## Read-only tools

- `search_hoa`
- `get_public_document`
- `list_documents`
- `get_public_financials`
- `list_public_events`
- `get_weather`
- `list_public_capabilities`

The server contains no write, payment, approval, resident-directory, or
credential-management tool.

## Data boundary

Alexa+ receives only authorized public records exposed by the HOA-owned MCP
server. Private credentials for Digits, Ramp, Zoho, and Google remain in
separate ingestion automations. Their approved read-only output is published as
small snapshots consumed by the MCP server.

## Add-on onboarding

Use Amazon's Alexa AI CLI MCP Toolkit flow:

1. Authenticate the Alexa developer account.
2. Create a public MCP add-on.
3. Point it to the production `/mcp` endpoint.
4. Run MCP introspection and test each read-only tool.
5. Complete Amazon's requested metadata and certification review.
6. Promote only after the production MCP health and Checkly monitors pass.

MCP Toolkit availability is program-controlled and currently documented for the
United States and selected partner onboarding. Public unauthenticated data does
not require user account linking; if Amazon requires add-on authentication,
implement OAuth 2.1 with PKCE at the MCP gateway without exposing upstream
credentials.

## Pre-approval checklist

- Production endpoint: `https://mcp.westminsterhoa.com/mcp`
- Protocol: Streamable HTTP, MCP `2025-06-18`
- Readiness: `https://mcp.westminsterhoa.com/ready`
- Authentication: public read-only data; no user account linking currently
  required
- Invocation name: `Westminster at Crabapple HOA`
- Short description: public HOA documents, financial disclosures, events, and
  weather
- Privacy boundary: no write tools, resident directory, credentials, payments,
  or approval actions
- Canonical data source links: retain URLs in every web result; strip them only
  for Alexa speech rendering
- Test prompts:
  - “Ask Westminster HOA how I can submit an ACC request.”
  - “Ask Westminster HOA for the current public financial snapshot.”
  - “Ask Westminster HOA what community events are coming up.”
  - “Ask Westminster HOA where to find pool rules.”

Before AWS onboarding, verify `tools/list`, each read-only tool, CORS preflight,
production readiness, and a no-source fallback response. If Amazon requires
authentication during enrollment, do not reuse a vendor credential; pause and
add gateway-level OAuth 2.1/PKCE with a separate client registration.
