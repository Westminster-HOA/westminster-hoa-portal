import puppeteer from "@cloudflare/puppeteer";
import { extractSource, normalizeEvents, sortEvents, SOURCES, summarizeUnnormalized } from "./sources.js";
import { handleHealthRequest } from "../../../src/worker-health.js";
import { logEvent } from "../../../src/structured-log.js";
import { notFoundResponse } from "../../../src/not-found.js";
import { createCalendar } from "./calendar.js";

const CACHE_KEY = "latest";

export default {
  async fetch(request, env, ctx) {
    const health = handleHealthRequest(request, "events", env, {
      cache: Boolean(env.EVENTS_CACHE),
      browser: Boolean(env.MYBROWSER)
    });
    if (health) return health;

    const url = new URL(request.url);
    if (request.method !== "GET" || !["/api/events", "/calendar.ics"].includes(url.pathname)) {
      return notFoundResponse(request);
    }
    const payload = await env.EVENTS_CACHE.get(CACHE_KEY, "json");
    if (!payload) {
      const refreshing = await env.EVENTS_CACHE.get("refreshing");
      if (!refreshing) {
        await env.EVENTS_CACHE.put("refreshing", "1", { expirationTtl: 300 });
        ctx.waitUntil(refreshEvents(env));
      }
      return url.pathname === "/calendar.ics"
        ? new Response(createCalendar([]), { status: 202, headers: calendarHeaders() })
        : Response.json({ events: [], refreshedAt: null, sources: {}, message: "Events are being collected." }, { status: 202, headers: corsHeaders(request, env) });
    }
    if (url.pathname === "/calendar.ics") {
      return new Response(createCalendar(payload.events || []), { headers: calendarHeaders() });
    }
    return Response.json(payload, { headers: corsHeaders(request, env) });
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(refreshEvents(env));
  }
};

function calendarHeaders() {
  return {
    "Content-Type": "text/calendar; charset=utf-8",
    "Cache-Control": "public, max-age=900, stale-while-revalidate=86400",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": 'inline; filename="westminster-hoa-events.ics"'
  };
}

export async function refreshEvents(env) {
  const collected = [];
  const sources = {};
  const previous = await env.EVENTS_CACHE.get(CACHE_KEY, "json");
  let browser;
  let browserLaunchError;
  try {
    for (const source of SOURCES) {
      let page;
      try {
        if (source.id !== "alpharetta") {
          if (!browser) {
            if (browserLaunchError) throw browserLaunchError;
            try {
              browser = await puppeteer.launch(env.MYBROWSER);
            } catch (error) {
              browserLaunchError = error;
              throw error;
            }
          }
          page = await browser.newPage();
          await page.setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
        }
        const raw = await extractSource(page, source);
        const events = normalizeEvents(raw, source);
        collected.push(...events);
        logEvent("info", "events.source_completed", {
          service: "events",
          source: source.id,
          rawCount: raw.length,
          normalizedCount: events.length
        });
        sources[source.id] = { status: "ok", count: events.length, rawCount: raw.length, sample: events.length ? [] : summarizeUnnormalized(raw) };
      } catch (error) {
        logEvent("warn", "events.source_failed", { service: "events", source: source.id, error });
        const staleEvents = (previous?.events || []).filter(event => event.id.startsWith(`${source.id}:`));
        collected.push(...staleEvents);
        sources[source.id] = staleEvents.length
          ? { status: "degraded", count: staleEvents.length, stale: true, message: "Using the last successful snapshot" }
          : { status: "error", message: "Source unavailable" };
      } finally {
        await page?.close();
      }
    }
    const payload = { events: sortEvents(mergeDuplicateEvents(collected)), refreshedAt: new Date().toISOString(), sources };
    await env.EVENTS_CACHE.put(CACHE_KEY, JSON.stringify(payload));
    return payload;
  } finally {
    await browser?.close();
    await env.EVENTS_CACHE.delete("refreshing");
  }
}

function mergeDuplicateEvents(events) {
  const merged = new Map();
  for (const event of events) {
    const key = `${normalizeText(event.title)}|${event.start.slice(0, 16)}|${normalizeText(event.location)}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, {
        ...event,
        sources: [{ name: event.source, url: event.url }]
      });
      continue;
    }
    if (!existing.sources.some(source => source.name === event.source)) {
      existing.sources.push({ name: event.source, url: event.url });
    }
  }
  return [...merged.values()].map(event => ({
    ...event,
    source: event.sources.length > 1 ? `${event.sources.length} sources` : event.source
  }));
}

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function corsHeaders(request, env) {
  const allowed = new Set(env.ENVIRONMENT === "staging"
    ? ["https://westminster-hoa-portal-staging.westminster-hoa.workers.dev"]
    : [
      "https://westminsterhoa.com",
      "https://www.westminsterhoa.com",
      "https://westminster-hoa-portal.westminster-hoa.workers.dev"
    ]);
  const origin = allowed.has(request.headers.get("Origin") || "")
    ? request.headers.get("Origin")
    : [...allowed][0];
  return {
    "Access-Control-Allow-Origin": origin,
    "Vary": "Origin",
    "Cache-Control": "public, max-age=60"
  };
}
