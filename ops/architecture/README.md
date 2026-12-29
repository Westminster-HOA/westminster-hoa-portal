# HOA infrastructure documentation

These documents describe the deployed Cloudflare architecture as of the latest
reviewed release. They are the operator source of truth; website content files
and generated assets are intentionally outside this documentation.

- [Architecture and data flows](architecture.md)
- [High-level design diagrams](hld.md)
- [Low-level design diagrams](lld.md)
- [Worker interface control document](workers-icd.md)
- [Pipeline interface control document](pipelines-icd.md)
- [Security, bindings, and secrets](security.md)
- [Operations runbook](runbooks.md)

## System boundary

The system publishes only approved public HOA information. The public clients
are the website, public MCP/Alexa clients, and the chatbot. Private Digits,
Ramp, Zoho, GitHub Actions, and Cloudflare administrative credentials never
enter browser or MCP responses.

## Production service set

| Service | Production resource | Public surface |
| --- | --- | --- |
| Portal | `westminster-hoa-portal` | website and `/api/chat` |
| Data Room | `westminster-hoa-data-room` | `data.westminsterhoa.com` |
| Retrieval | `westminster-hoa-retrieval` | `rag.westminsterhoa.com` for health/OIDC sync |
| Public MCP | `westminster-hoa-mcp` | `mcp.westminsterhoa.com/mcp` |
| Directory | `westminster-hoa-directory` | `directory.westminsterhoa.com` |
| Events | `westminster-hoa-events` | `events.westminsterhoa.com` |
| Weather | `westminster-hoa-weather` | `weather.westminsterhoa.com` |
| Plat Map | `westminster-plat-map` | `plats.westminsterhoa.com` |

Each has an isolated `-staging` Worker. Staging uses `workers.dev` and isolated
state where applicable.
