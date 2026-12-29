# Low-level design

## MCP tool-call request path

```mermaid
sequenceDiagram
  participant C as Alexa+ / MCP client
  participant M as MCP Worker
  participant R as Retrieval Worker
  participant V as Vectorize
  participant A as Workers AI
  participant P as Portal
  participant D as Data Room
  participant E as Events
  participant W as Weather

  C->>M: POST /mcp tools/call
  alt Alexa OAuth configured
    M->>M: Validate Bearer token / scope / expiry
  end
  M->>R: POST service-binding /search
  R->>A: Embed query with BGE-M3
  R->>V: topK query, metadata all
  R->>P: search.json and financial snapshot
  R->>E: live events
  R->>W: live structured weather
  R-->>M: normalized public results
  M-->>C: MCP content response
  opt Vectorize unavailable
    R->>D: compact candidate or lexical shards
  end
```

## Chat request path

```mermaid
sequenceDiagram
  participant U as Browser
  participant P as Portal Worker
  participant R as Retrieval Worker
  participant G as GLM-4.7 Flash
  participant K as Assistant KV

  U->>P: POST /api/chat
  P->>R: POST private /search profile=chat
  R-->>P: grounded matches + query terms
  P->>K: reserve daily/client budget
  alt AI allowed
    P->>G: excerpts + conversation + grounding prompt
    G-->>P: synthesized answer
    P-->>U: X-Assistant-Mode: ai
  else AI unavailable or budgeted
    P-->>U: X-Assistant-Mode: search
  end
```

## OCR and RAG ingestion

```mermaid
flowchart TB
  Drive[Drive sync] --> Build[Data Room build]
  Build --> Hash[SHA-256 source hash cache]
  Hash --> Extract{Extract type}
  Extract -->|native text| Text[Direct extraction]
  Extract -->|PDF/image scan| OCR[Tesseract OCR]
  Extract -->|Office| Office[DOCX/XLSX/PPTX extraction]
  Text --> Chunks[6000-character chunks]
  OCR --> Chunks
  Office --> Chunks
  Chunks --> Assets[Per-chunk, shard, candidate assets]
  Chunks --> Workflow[GitHub OIDC Vector sync]
  Workflow --> RetrievalSync[Retrieval /sync]
  RetrievalSync --> Embed[BGE-M3 embeddings]
  Embed --> Vector[(Vectorize)]
```

## Deployment control flow

```mermaid
flowchart LR
  PR[Pull request] --> Validate[Build/tests/dry runs]
  Validate --> Stage[Deploy staging Workers]
  Stage --> Smoke[Readiness and functional smoke tests]
  Smoke --> Approval[GitHub production approval]
  Approval --> Upload[Upload all immutable versions]
  Upload --> Promote[Deploy exact tagged versions]
  Promote --> Verify[Verify exact release SHA]
  Verify --> Monitor[Checkly and observability]
```

## Bindings

### Retrieval Worker

| Binding | Resource | Purpose |
| --- | --- | --- |
| `AI` | Workers AI | Query and chunk embeddings |
| `VECTORIZE` | `westminster-hoa-search` | Semantic retrieval |
| `PORTAL` | Portal Worker | Pages and financial snapshot |
| `DATA_ROOM` | Data Room Worker | Fallback indexes/full text |
| `EVENTS` | Events Worker | Live event candidates |
| `WEATHER` | Weather Worker | Structured current weather |

### MCP Worker

| Binding | Resource | Purpose |
| --- | --- | --- |
| `RETRIEVAL` | Retrieval Worker | Shared RAG search |
| `PORTAL` | Portal Worker | Financial and page tools |
| `DATA_ROOM` | Data Room Worker | Listing/full document tools |
| `EVENTS` | Events Worker | Event tool |
| `WEATHER` | Weather Worker | Weather tool |
| `OAUTH_CODES` | KV | OAuth state and search-response cache |

### Portal Worker

| Binding | Resource | Purpose |
| --- | --- | --- |
| `RETRIEVAL` | Retrieval Worker | Chat retrieval |
| `AI` | Workers AI | Chat synthesis |
| `ASSISTANT_USAGE` | KV | AI request/rate budgets |
| `ASSETS` | static build | Website content |
| `DATA_ROOM` | Data Room Worker | Direct public data access |
| `DIRECTORY` | Directory Worker | Password-gated directory |

## Performance contract

- MCP warm semantic path: target median <250 ms and p95 <500 ms.
- Cold semantic path is allowed to exceed 500 ms while the isolate/embedding
  path warms.
- `tools/list` and readiness must remain non-RAG and low latency.
- Chatbot end-to-end includes GLM synthesis and is expected to be 2–4 seconds.
