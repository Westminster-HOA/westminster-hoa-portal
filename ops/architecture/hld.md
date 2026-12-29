# High-level design

## System context

```mermaid
flowchart TB
  Residents[Residents and public visitors]
  Alexa[Alexa+]
  Operators[HOA operators]
  Drive[Google Drive]
  Digits[Digits]
  Ramp[Ramp]
  Tempest[Tempest Station API]
  Zoho[Zoho Directory]

  subgraph CF[Cloudflare Free infrastructure]
    Portal[Portal Worker + static assets]
    MCP[Public MCP Worker]
    Retrieval[Retrieval/RAG Worker]
    DataRoom[Data Room Worker + R2]
    Events[Events Worker]
    Weather[Weather Worker]
    Directory[Directory Worker]
    PlatMap[Plat Map Worker]
    AI[Workers AI]
    Vector[(Vectorize)]
    KV[(KV namespaces)]
  end

  Residents --> Portal
  Residents --> Directory
  Alexa --> MCP
  Operators --> Portal
  Drive --> DataRoom
  Digits --> Portal
  Ramp --> Portal
  Tempest --> Weather
  Zoho --> Directory

  Portal --> Retrieval
  MCP --> Retrieval
  Retrieval --> AI
  Retrieval --> Vector
  Retrieval --> Portal
  Retrieval --> DataRoom
  Retrieval --> Events
  Retrieval --> Weather
  MCP --> DataRoom
  Portal --> DataRoom
  Events --> KV
  Directory --> KV
```

## Trust boundary

- **Public:** Portal, Data Room, MCP, Events, Weather, Plat Map.
- **Conditionally public:** Directory after password/session authentication.
- **Private operational plane:** GitHub Actions, provider credentials, OAuth
  secrets, Cloudflare release tokens, raw Digits/Ramp responses.
- **Public publication point:** approved financial snapshot and OCR/index
  outputs; no private upstream credential crosses this boundary.

## Availability strategy

- Deterministic lexical indexes remain available if Workers AI or Vectorize
  fails.
- Portal chat falls back to source links when inference is disabled or budgeted.
- MCP remains read-only and can return direct source results.
- Data Room originals remain available independently from RAG.
- Each production Worker is versioned and released behind protected approval.

## Cost profile

The architecture uses Cloudflare Workers, Workers AI, Vectorize, KV, R2, and
GitHub Actions within configured free-tier limits. AI request caps and
deterministic fallback fail closed rather than causing paid overage.
