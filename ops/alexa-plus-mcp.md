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

Alexa+ receives only board-approved public records exposed by the HOA-owned MCP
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
