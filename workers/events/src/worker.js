import puppeteer from "@cloudflare/puppeteer";
import { enrichImages, extractSource, normalizeEvents, sortEvents, SOURCES } from "./sources.js";

const CACHE_KEY = "latest";
const TTL_SECONDS = 36 * 60 * 60;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/events" || request.method !== "GET") return new Response("Not Found", { status: 404 });
    const payload = await env.EVENTS_CACHE.get(CACHE_KEY, "json");
    if (!payload) {
      const refreshing = await env.EVENTS_CACHE.get("refreshing");
      if (!refreshing) {
        await env.EVENTS_CACHE.put("refreshing", "1", { expirationTtl: 300 });
        ctx.waitUntil(refreshEvents(env));
      }
      return Response.json({ events: [], refreshedAt: null, sources: {}, message: "Events are being collected." }, { status: 202, headers: corsHeaders() });
    }
    return Response.json(payload, { headers: corsHeaders() });
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(refreshEvents(env));
  }
};

export async function refreshEvents(env) {
  const browser = await puppeteer.launch(env.MYBROWSER);
  const collected = [];
  const sources = {};
  try {
    for (const source of SOURCES) {
      const page = await browser.newPage();
      try {
        await page.setUserAgent("Mozilla/5.0 (compatible; WestminsterHOAEvents/1.0; +https://westminsterhoa.com)");
        const raw = await extractSource(page, source);
        const events = normalizeEvents(raw, source);
        if (source.id === "awesome-alpharetta") await enrichImages(events);
        collected.push(...events);
        console.log(`Event source ${source.id} extracted`, { rawCount: raw.length, normalizedCount: events.length });
        sources[source.id] = { status: "ok", count: events.length, rawCount: raw.length };
      } catch (error) {
        console.error(`Event source ${source.id} failed`, error);
        sources[source.id] = { status: "error", message: "Source unavailable" };
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  const payload = { events: sortEvents(collected), refreshedAt: new Date().toISOString(), sources };
  await env.EVENTS_CACHE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: TTL_SECONDS });
  await env.EVENTS_CACHE.delete("refreshing");
  return payload;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "https://westminster-hoa-portal.westminster-hoa.workers.dev",
    "Cache-Control": "public, max-age=300"
  };
}
