# Architecture and data flows

## Runtime

```mermaid
flowchart LR
  User[Resident / browser] --> Portal[Portal Worker + assets]
  User --> MCP[MCP Worker]
  Alexa[Alexa+] --> MCP

  Portal --> Retrieval[Retrieval Worker]
  MCP --> Retrieval
  Retrieval --> PortalIndex[Portal search index]
  Retrieval --> Financials[Public financial snapshot]
  Retrieval --> Vector[(Cloudflare Vectorize)]
  Retrieval --> AI[Workers AI BGE-M3]
  Retrieval --> Events[Events Worker]
  Retrieval --> Weather[Weather JSON]
  Retrieval -. fallback .-> Data[Data Room search shards]
  Data --> R2[(R2 public documents)]
  MCP --> DataFull[Data Room full document index]
```

## RAG path

1. Google Drive synchronization writes public files to the Data Room
   repository and R2.
2. The Data Room build extracts text from Office/PDF/text formats and OCRs
   image-only documents.
3. Text is split into 6,000-character chunks and assigned stable IDs plus
   SHA-256 hashes.
4. The Vectorize sync workflow embeds changed chunks with BGE-M3 and stores
   title, URL, extraction method, and a 2,000-character excerpt as metadata.
5. Retrieval embeds a query and performs one Vectorize lookup.
6. Retrieval federates portal pages, authorized financial data, current events,
   and current Tempest weather.
7. Portal chat sends the grounded matches to GLM-4.7 Flash; MCP returns the
   grounded matches directly.
8. Lexical candidate/shard indexes remain the deterministic fallback.

## Publication boundary

```mermaid
flowchart LR
  Drive[Google Drive] --> Sync[GitHub Drive sync]
  Digits[Digits] --> Finance[Protected financial workflow]
  Ramp[Ramp] --> Finance
  Sync --> DataRoom[Public Data Room]
  Finance --> Snapshot[Reviewed public financial JSON]
  DataRoom --> Retrieval[Retrieval]
  Snapshot --> Retrieval
  Retrieval --> Portal[Public chatbot]
  Retrieval --> MCP[Public MCP / Alexa]
  Directory[Zoho resident directory] --> DirWorker[Directory Worker]
  DirWorker -. not connected .-> Retrieval
  DirWorker -. not connected .-> MCP
```

The Directory Worker is public only after password/session authorization and
is deliberately excluded from the chatbot, MCP, Retrieval, and Alexa.

## Deployment topology

- Pull requests run validation and Wrangler dry runs.
- Manual release deploys staging first.
- Production is protected by a GitHub Environment approval.
- Every Worker version is uploaded before any production promotion.
- Release smoke tests verify exact `GITHUB_SHA`.
- The Retrieval Worker is deployed before MCP and Portal consumers.
