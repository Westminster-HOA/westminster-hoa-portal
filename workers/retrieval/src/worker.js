import { z } from "zod";

const PORTAL_ORIGIN = "https://westminster-hoa-portal.westminster-hoa.workers.dev";
const DATA_ROOM_ORIGIN = "https://data.westminsterhoa.com";
const EVENTS_ORIGIN = "https://events.westminsterhoa.com";
const WEATHER_ORIGIN = "https://weather.westminsterhoa.com";

let cachedSearchCandidates;
let cachedSearchCandidatesAt = 0;
const chunkCache = new Map();
const searchRequest = z.object({
  query: z.string().trim().min(2).max(4000),
  limit: z.number().int().min(1).max(20).optional().default(10),
  profile: z.enum(["mcp", "chat"]).optional().default("mcp"),
  portalOrigin: z.string().url().optional()
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/health" || path === "/ready") return health(path, env);
    if (path === "/search") {
      if (url.hostname === "rag.westminsterhoa.com") {
        return Response.json({ error: "Not Found" }, { status: 404 });
      }
      return search(request, env);
    }
    if (path === "/sync") return syncVectors(request, env);
    return Response.json({ error: "Not Found" }, { status: 404 });
  }
};

function health(path, env) {
  const checks = {
    ai: Boolean(env.AI),
    vectorize: Boolean(env.VECTORIZE),
    portal: Boolean(env.PORTAL),
    dataRoom: Boolean(env.DATA_ROOM),
    events: Boolean(env.EVENTS),
    weather: Boolean(env.WEATHER)
  };
  const ready = Object.values(checks).every(Boolean);
  return Response.json({
    service: "retrieval",
    environment: env.ENVIRONMENT || "production",
    version: env.RELEASE_VERSION || "unknown",
    status: path === "/ready" ? (ready ? "ready" : "not-ready") : "ok",
    checks: path === "/ready" ? checks : undefined
  }, {
    status: path === "/ready" && !ready ? 503 : 200,
    headers: { "Cache-Control": "no-store" }
  });
}

async function search(request, env) {
  if (request.method !== "POST") {
    return Response.json({ error: "Method Not Allowed" }, {
      status: 405,
      headers: { Allow: "POST" }
    });
  }
  let payload;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = searchRequest.safeParse(payload);
  if (!parsed.success) return Response.json({ error: "Invalid search options." }, { status: 400 });
  const { query, limit, profile, portalOrigin } = parsed.data;
  try {
    const terms = queryTerms(query);
    const results = profile === "chat"
      ? await chatSearch(env, query, limit, validOrigin(portalOrigin, env), terms)
      : await mcpSearch(env, query, limit);
    return Response.json({ query, results, ...(terms ? { terms } : {}) }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error(JSON.stringify({ message: "Retrieval search failed", error: String(error) }));
    return Response.json({ error: "Public search indexes are temporarily unavailable." }, { status: 503 });
  }
}

async function mcpSearch(env, query, limit) {
  const portalOrigin = env.PORTAL_ORIGIN || PORTAL_ORIGIN;
  const [portal, archive, financialsResponse, eventsResponse, weatherResponse] = await Promise.all([
    env.PORTAL.fetch(new Request(`${portalOrigin}/search.json`)),
    searchDataRoom(env, query),
    env.PORTAL.fetch(new Request(`${portalOrigin}/financials_live.json`)),
    env.EVENTS.fetch(new Request(`${env.EVENTS_ORIGIN || EVENTS_ORIGIN}/api/events`)),
    env.WEATHER.fetch(new Request(`${env.WEATHER_ORIGIN || WEATHER_ORIGIN}/api/weather`))
  ]);
  const candidates = [
    ...((await checkedJson(portal)).items || []),
    ...archive,
    ...await financialSearchCandidates(financialsResponse, portalOrigin, query),
    ...(await liveSearchCandidates(eventsResponse, weatherResponse))
  ];
  const terms = queryTerms(query);
  return candidates
    .map(item => ({
      title: item.title,
      url: item.url || new URL(item.location, portalOrigin).href,
      text: item.text || "",
      source: item.source || "Public Page",
      score: terms.reduce((score, term) =>
        score + (`${item.title} ${item.text || ""}`.toLowerCase().includes(term) ? 1 : 0), 0) +
        (Number.isFinite(item.shardScore) ? item.shardScore * 100 : 0)
    }))
    .filter(item => item.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

async function chatSearch(env, query, limit, requestedPortalOrigin, terms) {
  const portalOrigin = requestedPortalOrigin || env.PORTAL_ORIGIN || PORTAL_ORIGIN;
  const [docsRes, archive, financialsRes, eventsRes, weatherRes] = await Promise.all([
    env.PORTAL.fetch(new Request(`${portalOrigin}/search.json`)),
    searchDataRoom(env, query),
    env.PORTAL.fetch(new Request(`${portalOrigin}/financials_live.json`)),
    env.EVENTS.fetch(new Request(`${env.EVENTS_ORIGIN || EVENTS_ORIGIN}/api/events`)),
    env.WEATHER.fetch(new Request(`${env.WEATHER_ORIGIN || WEATHER_ORIGIN}/api/weather`))
  ]);
  if (!docsRes.ok) throw new Error(`Search index request failed: portal=${docsRes.status}`);
  const candidates = [];
  const docs = await docsRes.json();
  if (!Array.isArray(docs.items)) throw new Error("Invalid portal search index.");
  for (const doc of docs.items) {
    candidates.push({
      source: "Public Page",
      title: doc.title,
      url: new URL(doc.location, `${portalOrigin}/`).href,
      text: doc.text || ""
    });
  }
  candidates.push(...archive);
  candidates.push(...await financialSearchCandidates(financialsRes, portalOrigin, query));
  candidates.push(...await liveSearchCandidates(eventsRes, weatherRes));
  return candidates
    .map(item => ({
      ...item,
      score: item.source === "Public Financial Aggregation"
        ? 1_000_000 + relevanceScore(item, terms)
        : relevanceScore(item, terms)
    }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

async function searchDataRoom(env, query) {
  const requestedTerms = queryTermsLocal(query);
  let lexical = cachedSearchCandidates && Date.now() - cachedSearchCandidatesAt < 60_000
    ? scoreSearchCandidates(cachedSearchCandidates, query)
    : [];
  if (!lexical.length) {
    try {
      const response = await env.DATA_ROOM.fetch(new Request(
        `${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/search-index/candidates.json`
      ));
      if (response.ok) {
        cachedSearchCandidates = (await response.json()).candidates || [];
        cachedSearchCandidatesAt = Date.now();
        lexical = scoreSearchCandidates(cachedSearchCandidates, query);
      }
    } catch (error) {
      console.warn(JSON.stringify({
        message: "Compact Data Room search failed; continuing to semantic search",
        error: String(error)
      }));
    }
  }
  if (lexical.length && lexical[0].shardScore >= requestedTerms.length * 5) return lexical;
  if (env.AI && env.VECTORIZE) {
    try {
      const embedded = await env.AI.run("@cf/baai/bge-m3", { text: [query] });
      const vector = embedded?.data?.[0];
      if (Array.isArray(vector)) {
        const semantic = await env.VECTORIZE.query(vector, {
          topK: 20,
          returnMetadata: "all"
        });
        const results = (semantic.matches || [])
          .filter(match => match.metadata?.url && match.metadata?.text)
          .map(match => ({
            title: match.metadata.title,
            url: match.metadata.url,
            text: match.metadata.text,
            method: match.metadata.method || "vector",
            source: "Public Document",
            shardScore: match.score
          }));
        if (results.length) return results;
      }
    } catch (error) {
      console.warn(JSON.stringify({
        message: "Semantic Data Room search failed; using keyword shards",
        error: String(error)
      }));
    }
  }
  if (lexical.length && lexical[0].shardScore >= requestedTerms.length * 5) return lexical;
  if (lexical.length) return lexical;
  const base = env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN;
  const terms = [...new Set(query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/)
    .filter(term => term.length > 2))];
  const postings = await Promise.all(terms.map(async term => {
    const shard = /^[a-z0-9]/.test(term) ? term[0] : "_";
    const response = await env.DATA_ROOM.fetch(new Request(`${base}/search-index/${shard}.json`));
    if (!response.ok) throw new Error(`Search shard failed: ${response.status}`);
    return (await response.json())[term] || [];
  }));
  const scores = new Map();
  for (const posting of postings) {
    for (const [id, frequency] of posting) scores.set(id, (scores.get(id) || 0) + frequency);
  }
  const ids = [...scores].sort((a, b) => b[1] - a[1]).slice(0, 20);
  const chunks = await Promise.all(ids.map(([id]) => getSearchChunk(env, id)));
  return chunks.filter(Boolean).map((chunk, index) => ({
    ...chunk,
    shardScore: ids[index][1]
  }));
}

function scoreSearchCandidates(candidates, query) {
  const terms = queryTermsLocal(query);
  return candidates.map(candidate => {
    const title = String(candidate.title || "").toLowerCase();
    const text = String(candidate.text || "").toLowerCase();
    return {
      ...candidate,
      shardScore: terms.reduce((score, term) =>
        score + (title.includes(term) ? 5 : 0) + (text.includes(term) ? 2 : 0), 0)
    };
  }).filter(candidate => candidate.shardScore > 0)
    .sort((a, b) => b.shardScore - a.shardScore)
    .slice(0, 20);
}

async function liveSearchCandidates(eventsResponse, weatherResponse) {
  const candidates = [];
  if (eventsResponse.ok) {
    const events = await eventsResponse.json();
    for (const event of events.events || []) {
      candidates.push({
        title: event.title || "Community event",
        url: event.url || `${EVENTS_ORIGIN}/api/events`,
        text: `${event.description || ""} ${event.location || ""} ${event.start || ""}`,
        source: "Public Event"
      });
    }
  }
  if (weatherResponse.ok) {
    candidates.push({
      title: "Current Westminster HOA Weather",
      url: `${WEATHER_ORIGIN}/api/weather`,
      text: JSON.stringify(await weatherResponse.json()),
      source: "Tempest Weather"
    });
  }
  return candidates;
}

async function financialSearchCandidates(response, portalOrigin, query) {
  if (!response.ok) return [];
  const financials = await response.json().catch(() => null);
  if (!financials) return [];
  const candidates = [{
    title: `Public HOA Financial Snapshot ${financials.as_of_date || ""}`.trim(),
    url: `${portalOrigin}/financials_live.json`,
    text: JSON.stringify(financials),
    source: "Public Financial Snapshot"
  }];
  const aggregation = financialAggregation(financials, query, portalOrigin);
  if (aggregation) candidates.unshift(aggregation);
  return candidates;
}

function financialAggregation(financials, query, portalOrigin) {
  const normalized = String(query || "").toLowerCase();
  if (!/(spend|spent|cost|total|how much|expenses?)/.test(normalized)) return null;
  const explicitYear = normalized.match(/\b(20\d{2})\b/)?.[1];
  const year = explicitYear || financials.as_of_date?.slice(0, 4);
  if (!year) return null;
  const intent = financialIntent(normalized, financials.transactions || []);
  if (!intent) return null;
  const matching = (financials.transactions || []).filter(transaction =>
    transaction.date?.startsWith(year) && intent.matches(transaction)
  );
  const digitsMerchants = new Set(matching
    .filter(transaction => transaction.source === "Digits")
    .map(transaction => normalizeMerchant(transaction.merchant)));
  const transactions = matching.filter(transaction =>
    transaction.source === "Digits" ||
    !digitsMerchants.has(normalizeMerchant(transaction.merchant))
  );
  if (!transactions.length) return null;
  const total = transactions.reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  const byCategory = {};
  for (const transaction of transactions) {
    const category = transaction.category || "Uncategorized";
    byCategory[category] = (byCategory[category] || 0) + Number(transaction.amount || 0);
  }
  const breakdown = Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount]) =>
      `${category}: $${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    ).join("; ");
  const formatted = total.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return {
    title: `${intent.label} spending in ${year}`,
    url: `${portalOrigin}/financials_live.json`,
    text: `The public financial snapshot records $${formatted} in ${intent.label.toLowerCase()} spending for ${year} across ${transactions.length} transactions. ${breakdown}.`,
    source: "Public Financial Aggregation",
    shardScore: 100
  };
}

function financialIntent(query, transactions) {
  const merchants = [...new Set(transactions.map(transaction => transaction.merchant).filter(Boolean))];
  const directMerchant = merchants
    .filter(merchant => matchesMerchantQuery(query, merchant))
    .sort((a, b) => normalizeMerchant(b).length - normalizeMerchant(a).length)[0];
  if (directMerchant) {
    return {
      label: directMerchant,
      matches: transaction => normalizeMerchant(transaction.merchant) === normalizeMerchant(directMerchant)
    };
  }

  const aliases = [
    [/\b(electricity|electric)\b/, "Electricity", /\b(electric|power)\b/i],
    [/\b(broadband|internet)\b/, "Internet", transaction =>
      /\b(internet|phone)\b/i.test(transaction.category || "") ||
      ["att", "voipms", "lingo"].includes(normalizeMerchant(transaction.merchant))],
    [/\b(lawn|grounds)\b/, "Landscaping", /\blandscaping\b/i],
    [/\bswim(?:ming)?\b/, "Pool", /\bpool\b/i],
    [/\b(attorney|law)\b/, "Legal", /\blegal\b/i],
    [/\b(camera|surveillance)\b/, "Security", /\bsecurity\b/i]
  ].find(([pattern]) => pattern.test(query));
  if (aliases) {
    const [, label, match] = aliases;
    return {
      label,
      matches: transaction => typeof match === "function"
        ? match(transaction)
        : match.test(`${transaction.merchant} ${transaction.category}`)
    };
  }

  const ignoredWords = new Set([
    "a", "all", "and", "at", "did", "do", "does", "expenses", "expense", "for", "from", "hoa",
    "how", "in", "much", "of", "on", "our", "spend", "spent", "spending", "the", "this",
    "total", "we", "with", "year"
  ]);
  const queryWords = new Set(query.match(/[a-z]{3,}/g)?.filter(word => !ignoredWords.has(word)) || []);
  const categories = [...new Set(transactions.map(transaction => transaction.category).filter(Boolean))];
  const matchedCategories = categories.filter(category =>
    category.toLowerCase().match(/[a-z]{3,}/g)?.some(word => queryWords.has(word))
  );
  if (matchedCategories.length) {
    const categorySet = new Set(matchedCategories);
    const matchedWords = [...queryWords].filter(word =>
      matchedCategories.some(category => category.toLowerCase().includes(word))
    );
    return {
      label: titleCase(matchedWords.join(" ") || "Matching"),
      matches: transaction => categorySet.has(transaction.category)
    };
  }

  if (/(total|overall|all).*(expenses?|spending)|expenses?/.test(query)) {
    return { label: "Total", matches: () => true };
  }
  return null;
}

function matchesMerchantQuery(query, merchant) {
  const normalized = normalizeMerchant(merchant);
  if (!normalized) return false;
  const tokens = new Set(query.match(/[a-z0-9]{2,}/g) || []);
  const punctuationInsensitiveQuery = normalizeMerchant(query);
  if (normalized.length <= 4 && (tokens.has(normalized) || punctuationInsensitiveQuery.includes(normalized))) return true;
  if (normalizeMerchant(query).includes(normalized) && normalized.length >= 4) return true;
  const merchantWords = merchant.toLowerCase().match(/[a-z0-9]+/g) || [];
  return merchantWords.length > 1 &&
    new RegExp(`\\b${merchantWords.map(escapeRegExp).join("\\s*[&./-]?\\s*")}\\b`, "i").test(query);
}

function titleCase(value) {
  return value.replace(/\b\w/g, character => character.toUpperCase());
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeMerchant(value) {
  return String(value || "").toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

async function getSearchChunk(env, id) {
  const now = Date.now();
  const cached = chunkCache.get(id);
  if (cached && now - cached.at < 60_000) return cached.value;
  const response = await env.DATA_ROOM.fetch(
    new Request(`${env.DATA_ROOM_ORIGIN || DATA_ROOM_ORIGIN}/search-index/chunks/${id}.json`)
  );
  const value = response.ok ? await response.json() : null;
  chunkCache.set(id, { value, at: now });
  if (chunkCache.size > 200) chunkCache.delete(chunkCache.keys().next().value);
  return value;
}

function queryTermsLocal(query) {
  return [...new Set(query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/).filter(term => term.length > 2))];
}

const STOP_WORDS = new Set([
  "about", "after", "also", "and", "are", "can", "could", "does", "for",
  "from", "have", "how", "into", "its", "our", "please", "should", "some",
  "that", "the", "their", "there", "these", "they", "this", "those", "want",
  "was", "what", "when", "where", "which", "who", "will", "with", "would",
  "you", "your"
]);

function queryTerms(query) {
  return [...new Set(query.toLowerCase().split(/\W+/)
    .filter(word => word.length > 2 && !STOP_WORDS.has(word)))];
}

function relevanceScore(item, terms) {
  const title = item.title.toLowerCase();
  const text = item.text.toLowerCase();
  return terms.reduce((score, term) => {
    const titleHits = title.split(term).length - 1;
    const textHits = Math.min(text.split(term).length - 1, 3);
    return score + (titleHits * 5) + (textHits * 2);
  }, 0);
}

async function checkedJson(response) {
  if (!response.ok) throw new Error(`Upstream request failed: ${response.status}`);
  return response.json();
}

function validOrigin(value, env) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const allowed = new Set([
      env.PORTAL_ORIGIN,
      PORTAL_ORIGIN,
      "https://westminsterhoa.com",
      "https://www.westminsterhoa.com",
      "https://westminster-hoa-portal.westminster-hoa.workers.dev",
      "https://westminster-hoa-portal-staging.westminster-hoa.workers.dev"
    ].filter(Boolean));
    return url.protocol === "https:" && allowed.has(url.origin) ? url.origin : null;
  } catch {
    return null;
  }
}

async function syncVectors(request, env) {
  if (!env.VECTORIZE || !env.AI) return new Response("Vector search is not configured.", { status: 503 });
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("Authorization") || "")?.[1];
  if (!token || !(await verifyGitHubActionsToken(token))) {
    return new Response("Unauthorized", { status: 401 });
  }
  let payload;
  try {
    payload = await request.json();
  } catch {
    return new Response("Invalid JSON.", { status: 400 });
  }
  if (payload?.deleteIds) {
    if (!Array.isArray(payload.deleteIds) || payload.deleteIds.length > 1000 ||
        payload.deleteIds.some(id => typeof id !== "string")) {
      return new Response("Invalid vector deletion batch.", { status: 400 });
    }
    await env.VECTORIZE.deleteByIds(payload.deleteIds);
    return Response.json({ deleted: payload.deleteIds.length });
  }
  const chunks = payload;
  if (!Array.isArray(chunks) || !chunks.length || chunks.length > 4 ||
      chunks.some(chunk => !chunk.id || !chunk.text || chunk.text.length > 6000 ||
        !chunk.title || !chunk.url)) {
    return new Response("Invalid vector batch.", { status: 400 });
  }
  const embedded = await env.AI.run("@cf/baai/bge-m3", {
    text: chunks.map(chunk => chunk.text)
  });
  if (!Array.isArray(embedded?.data) || embedded.data.length !== chunks.length) {
    throw new Error("Workers AI returned an invalid embedding batch.");
  }
  await env.VECTORIZE.upsert(chunks.map((chunk, index) => ({
    id: chunk.id,
    values: embedded.data[index],
    metadata: {
      title: chunk.title.slice(0, 512),
      url: chunk.url,
      text: chunk.text.slice(0, 2000),
      method: chunk.method || "vector",
      sha256: chunk.sha256
    }
  })));
  return Response.json({ synced: chunks.length });
}

let githubJwks;
let githubJwksAt = 0;
async function verifyGitHubActionsToken(token) {
  try {
    const [encodedHeader, encodedPayload, encodedSignature] = token.split(".");
    if (!encodedHeader || !encodedPayload || !encodedSignature) return false;
    const header = JSON.parse(atobUrl(encodedHeader));
    const payload = JSON.parse(atobUrl(encodedPayload));
    if (payload.iss !== "https://token.actions.githubusercontent.com" ||
        payload.aud !== "westminster-vectorize" ||
        payload.repository !== "Westminster-HOA/westminster-hoa-data-room" ||
        payload.ref !== "refs/heads/main" ||
        payload.event_name !== "workflow_dispatch" ||
        payload.workflow !== "Sync Data Room Vector Search" ||
        !payload.exp || payload.exp * 1000 < Date.now()) return false;
    const now = Date.now();
    if (!githubJwks || now - githubJwksAt > 3600_000) {
      const response = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks");
      if (!response.ok) return false;
      githubJwks = await response.json();
      githubJwksAt = now;
    }
    const jwk = githubJwks.keys.find(key => key.kid === header.kid);
    if (!jwk || header.alg !== "RS256") return false;
    const key = await crypto.subtle.importKey("jwk", jwk, {
      name: "RSASSA-PKCS1-v1_5",
      hash: "SHA-256"
    }, false, ["verify"]);
    return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key,
      base64UrlBytes(encodedSignature),
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`));
  } catch {
    return false;
  }
}

function atobUrl(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), character => character.charCodeAt(0)));
}

function base64UrlBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}
