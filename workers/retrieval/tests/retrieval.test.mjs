import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/worker.js";

const bindings = () => ({
  AI: { run: async () => ({ data: [[0.1, 0.2]] }) },
  VECTORIZE: {
    query: async () => ({ matches: [] }),
    upsert: async () => {},
    deleteByIds: async () => {}
  },
  PORTAL: { fetch: async () => Response.json({ items: [] }) },
  DATA_ROOM: { fetch: async () => Response.json({ candidates: [] }) },
  EVENTS: { fetch: async () => Response.json({ events: [] }) },
  WEATHER: { fetch: async () => Response.json({ temperature: 70 }) }
});

test("retrieval health reports all required service dependencies", async () => {
  const healthy = await worker.fetch(new Request("https://retrieval.example/ready"), bindings());
  assert.equal(healthy.status, 200);
  assert.deepEqual(await healthy.json(), {
    service: "retrieval",
    environment: "production",
    version: "unknown",
    status: "ready",
    checks: {
      ai: true,
      vectorize: true,
      portal: true,
      dataRoom: true,
      events: true,
      weather: true
    }
  });
  assert.equal((await worker.fetch(
    new Request("https://retrieval.example/health"), {}
  )).status, 200);
  assert.equal((await worker.fetch(
    new Request("https://retrieval.example/ready"), {}
  )).status, 503);
});

test("search only accepts bounded JSON POST requests", async () => {
  const env = bindings();
  assert.equal((await worker.fetch(new Request("https://retrieval.example/search"), env)).status, 405);
  assert.equal((await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: "{"
  }), env)).status, 400);
  assert.equal((await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({ query: "dues", limit: 21 })
  }), env)).status, 400);
  assert.equal((await worker.fetch(new Request("https://rag.westminsterhoa.com/search", {
    method: "POST",
    body: JSON.stringify({ query: "dues" })
  }), env)).status, 404);
});

test("MCP profile federates semantic documents, portal, events, and weather", async () => {
  const requests = [];
  const env = bindings();
  env.PORTAL.fetch = async request => {
    requests.push(request.url);
    return Response.json({ items: [
      { title: "Pool dues", location: "community/dues/", text: "Annual dues information" }
    ] });
  };
  env.VECTORIZE.query = async (vector, options) => {
    assert.deepEqual(vector, [0.1, 0.2]);
    assert.deepEqual(options, { topK: 20, returnMetadata: "all" });
    return { matches: [{
      score: 0.93,
      metadata: {
        title: "Dues policy",
        url: "https://data.westminsterhoa.com/files/dues.txt",
        text: "Dues are approved annually."
      }
    }] };
  };
  env.EVENTS.fetch = async request => {
    requests.push(request.url);
    return Response.json({ events: [{
      title: "Pool party",
      url: "https://events.westminsterhoa.com/pool",
      description: "Dues-paying members are welcome",
      start: "2027-06-01"
    }] });
  };
  env.WEATHER.fetch = async request => {
    requests.push(request.url);
    return Response.json({ forecast: "pool weather" });
  };

  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({ query: "dues", limit: 2, profile: "mcp" })
  }), env);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.query, "dues");
  assert.deepEqual(payload.results.map(result => result.title), ["Dues policy", "Pool dues"]);
  assert.ok(requests.includes("https://westminster-hoa-portal.westminster-hoa.workers.dev/search.json"));
});

test("exact lexical matches avoid query embedding work", async () => {
  const env = bindings();
  let embeddings = 0;
  env.AI.run = async () => {
    embeddings += 1;
    return { data: [[0.1, 0.2]] };
  };
  env.DATA_ROOM.fetch = async request => {
    if (request.url.endsWith("/candidates.json")) {
      return Response.json({ candidates: [{
        title: "ACC Application",
        url: "https://data.westminsterhoa.com/files/ACC.pdf",
        text: "Submit the ACC application",
        source: "Public Document"
      }] });
    }
    return Response.json({ items: [] });
  };
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({ query: "ACC application", profile: "mcp" })
  }), env);
  assert.equal(response.status, 200);
  assert.equal(embeddings, 0);
});

test("MCP profile falls back from Workers AI through compact and shard indexes", async () => {
  const env = bindings();
  env.AI.run = async () => { throw new Error("inference unavailable"); };
  env.DATA_ROOM.fetch = async request => {
    const path = new URL(request.url).pathname;
    if (path.endsWith("/candidates.json")) return new Response("Unavailable", { status: 503 });
    if (path.endsWith("/search-index/d.json")) return Response.json({ dues: [["dues-1", 3]] });
    if (path.endsWith("/chunks/dues-1.json")) {
      return Response.json({
        title: "Archived dues",
        url: "https://data.westminsterhoa.com/files/dues.txt",
        text: "Archived dues schedule"
      });
    }
    return new Response("Not Found", { status: 404 });
  };
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({ query: "dues", limit: 10 })
  }), env);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.results[0].title, "Archived dues");
  assert.equal(payload.results[0].score, 301);
});

test("chat profile preserves weighted ranking, financials, and caller origin", async () => {
  const env = bindings();
  env.PORTAL.fetch = async request => request.url.endsWith("/financials_live.json")
    ? Response.json({ as_of_date: "2026-12-29", note: "Power expense", amount: 125 })
    : Response.json({ items: [{
      title: "ACC approval",
      location: "acc/",
      text: "Approval guidance"
    }] });
  env.DATA_ROOM.fetch = async request => {
    assert.equal(request.url, "https://data.westminsterhoa.com/search-index/candidates.json");
    return Response.json({ candidates: [{
      title: "Power approval notes",
      url: "/files/power.txt",
      text: "Power meter approval"
    }] });
  };
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({
      query: "approval power",
      limit: 6,
      profile: "chat",
      portalOrigin: "https://westminster-hoa-portal.westminster-hoa.workers.dev"
    })
  }), env);
  assert.equal(response.status, 200);
  const payload = await response.json();
  const results = payload.results;
  assert.deepEqual(payload.terms, ["approval", "power"]);
  assert.equal(results.length, 3);
  assert.equal(results[0].title, "Power approval notes");
  assert.equal(results[1].title, "ACC approval");
  assert.equal(results[2].url, "https://westminster-hoa-portal.westminster-hoa.workers.dev/financials_live.json");
});

test("aggregates annual electricity spend from public financial transactions", async () => {
  const env = bindings();
  env.AI.run = async () => ({ data: [[0.1, 0.2]] });
  env.VECTORIZE.query = async () => ({ matches: [] });
  env.PORTAL.fetch = async request => request.url.endsWith("/financials_live.json")
    ? Response.json({
      as_of_date: "2026-12-29",
      transactions: [
        { date: "2026-01-01", merchant: "Georgia Power", category: "Pool Power", amount: 125 },
        { date: "2026-02-01", merchant: "Georgia Power", category: "Tennis Power", amount: 75 },
        { date: "2025-02-01", merchant: "Georgia Power", category: "Pool Power", amount: 999 },
        { date: "2026-02-01", merchant: "Republic Services", category: "Utilities", amount: 60 }
      ]
    })
    : Response.json({ items: [] });
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({
      query: "How much did we spend on electricity this year?",
      profile: "chat"
    })
  }), env);
  const payload = await response.json();
  assert.equal(payload.results[0].title, "Electricity spending in 2026");
  assert.match(payload.results[0].text, /\$200\.00/);
  assert.match(payload.results[0].text, /Pool Power: \$125\.00/);
  assert.doesNotMatch(payload.results[0].text, /999|Republic/);
});

test("aggregates annual internet spend without including unrelated utilities", async () => {
  const env = bindings();
  env.AI.run = async () => ({ data: [[0.1, 0.2]] });
  env.VECTORIZE.query = async () => ({ matches: [] });
  env.PORTAL.fetch = async request => request.url.endsWith("/financials_live.json")
    ? Response.json({
      as_of_date: "2026-12-29",
      transactions: [
        { date: "2026-01-01", merchant: "AT&T", category: "Utilities", amount: 60 },
        { date: "2026-02-01", merchant: "Lingo", category: "Internet", amount: 90 },
        { date: "2026-02-05", merchant: "AT&T", category: "Utilities", amount: 60, source: "Ramp" },
        { date: "2026-03-02", merchant: "IP Phone Warehouse", category: "Pool House Repairs & Maintenance", amount: 500 },
        { date: "2026-03-01", merchant: "Georgia Power", category: "Utilities", amount: 1000 }
      ].map(transaction => ({ source: "Digits", ...transaction }))
    })
    : Response.json({ items: [] });
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({
      query: "How much did we spend on internet this year?",
      profile: "chat"
    })
  }), env);
  const payload = await response.json();
  assert.equal(payload.results[0].title, "Internet spending in 2026");
  assert.match(payload.results[0].text, /\$150\.00/);
  assert.doesNotMatch(payload.results[0].text, /Georgia Power/);
});

test("aggregates named internet merchant without including other providers", async () => {
  const env = bindings();
  env.AI.run = async () => ({ data: [[0.1, 0.2]] });
  env.VECTORIZE.query = async () => ({ matches: [] });
  env.PORTAL.fetch = async request => request.url.endsWith("/financials_live.json")
    ? Response.json({
      as_of_date: "2026-12-29",
      transactions: [
        { date: "2026-01-01", merchant: "AT&T", category: "Pool Internet / Phone", amount: 60, source: "Digits" },
        { date: "2026-02-01", merchant: "Voip.Ms", category: "Pool Internet / Phone", amount: 15, source: "Digits" },
        { date: "2026-03-01", merchant: "Lingo", category: "Pool Internet / Phone", amount: 200.34, source: "Digits" }
      ]
    })
    : Response.json({ items: [] });
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({
      query: "How much did we spend with AT&T this year?",
      profile: "chat"
    })
  }), env);
  const payload = await response.json();
  assert.equal(payload.results[0].title, "AT&T spending in 2026");
  assert.match(payload.results[0].text, /\$60\.00/);
  assert.doesNotMatch(payload.results[0].text, /Voip|Lingo/);
});

test("recognizes AT&T punctuation in natural language", async () => {
  const env = bindings();
  env.AI.run = async () => ({ data: [[0.1, 0.2]] });
  env.VECTORIZE.query = async () => ({ matches: [] });
  env.PORTAL.fetch = async request => request.url.endsWith("/financials_live.json")
    ? Response.json({
      as_of_date: "2026-12-29",
      transactions: [
        { date: "2026-01-01", merchant: "AT&T", category: "Pool Internet / Phone", amount: 60, source: "Digits" },
        { date: "2026-02-01", merchant: "Voip.Ms", category: "Pool Internet / Phone", amount: 15, source: "Digits" }
      ]
    })
    : Response.json({ items: [] });
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({
      query: "How much did the HOA spend at AT&T this year?",
      profile: "chat"
    })
  }), env);
  const payload = await response.json();
  assert.equal(payload.results[0].title, "AT&T spending in 2026");
  assert.match(payload.results[0].text, /\$60\.00/);
});

test("keeps authoritative financial aggregation ahead of lexical matches", async () => {
  const env = bindings();
  env.AI.run = async () => ({ data: [[0.1, 0.2]] });
  env.VECTORIZE.query = async () => ({ matches: [] });
  env.PORTAL.fetch = async request => {
    if (request.url.endsWith("/financials_live.json")) {
      return Response.json({
        as_of_date: "2026-12-29",
        transactions: [
          { date: "2026-01-01", merchant: "AT&T", category: "Pool Internet / Phone", amount: 60, source: "Digits" }
        ]
      });
    }
    return Response.json({
      items: Array.from({ length: 8 }, (_, index) => ({
        title: `AT&T HOA spending year ${index}`,
        location: `documents/spending-${index}/`,
        text: "How much did the HOA spend at AT&T this year?"
      }))
    });
  };
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({
      query: "How much did the HOA spend at AT&T this year?",
      profile: "chat"
    })
  }), env);
  const payload = await response.json();
  assert.equal(payload.results.length, 10);
  assert.equal(payload.results[0].source, "Public Financial Aggregation");
  assert.match(payload.results[0].text, /\$60\.00/);
});

test("aggregates total annual expenses from the authoritative financial sources", async () => {
  const env = bindings();
  env.AI.run = async () => ({ data: [[0.1, 0.2]] });
  env.VECTORIZE.query = async () => ({ matches: [] });
  env.PORTAL.fetch = async request => request.url.endsWith("/financials_live.json")
    ? Response.json({
      as_of_date: "2026-12-29",
      transactions: [
        { date: "2026-01-01", merchant: "AT&T", category: "Pool Internet / Phone", amount: 100, source: "Digits" },
        { date: "2026-01-02", merchant: "AT&T", category: "Utilities", amount: 100, source: "Ramp" },
        { date: "2026-01-03", merchant: "Local Vendor", category: "Repairs and Maintenance", amount: 50, source: "Ramp" },
        { date: "2025-01-01", merchant: "Old Vendor", category: "Repairs and Maintenance", amount: 500, source: "Digits" }
      ]
    })
    : Response.json({ items: [] });
  const response = await worker.fetch(new Request("https://retrieval.example/search", {
    method: "POST",
    body: JSON.stringify({
      query: "How much did the HOA spend on expenses this year?",
      profile: "chat"
    })
  }), env);
  const payload = await response.json();
  assert.equal(payload.results[0].title, "Total spending in 2026");
  assert.match(payload.results[0].text, /\$150\.00/);
  assert.match(payload.results[0].text, /2 transactions/);
  assert.doesNotMatch(payload.results[0].text, /\$500\.00/);
});

test("vector sync remains authenticated", async () => {
  const response = await worker.fetch(new Request("https://retrieval.example/sync", {
    method: "POST",
    body: "[]"
  }), bindings());
  assert.equal(response.status, 401);
});
