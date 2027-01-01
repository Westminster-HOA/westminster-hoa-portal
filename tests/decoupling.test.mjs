import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildPortal } from "../scripts/build.mjs";
import worker from "../src/worker.js";
import { onRequestPost } from "../functions/api/chat.js";
import { handleResidentListingRequest } from "../functions/api/resident-listing.js";
import { handleAccRequest } from "../functions/api/acc-request.js";
import { handleViolationReport } from "../functions/api/violation-report.js";
import { handleDirectoryRequest } from "../workers/directory/src/handler.js";
import { normalizeEvents, sortEvents } from "../workers/events/src/sources.js";
import eventsWorker from "../workers/events/src/worker.js";
import { createCalendar, escapeText, foldLine, formatTimestamp } from "../workers/events/src/calendar.js";
import { formatLogRecord } from "../src/structured-log.js";
import { notFoundResponse } from "../src/not-found.js";
import platMapWorker from "../workers/plat-map/src/worker.js";
import { directoryIdentity, startDirectoryAuth } from "../src/auth0-directory.js";

function rateLimiter({ allowed = true, counts = [1], assertReservation } = {}) {
  return {
    getByName() {
      return {
        fetch: async (_url, init) => {
          const { entries } = JSON.parse(init.body);
          assertReservation?.(entries);
          return Response.json({ allowed, counts, deniedIndex: allowed ? -1 : 0 });
        }
      };
    }
  };
}

test("worker 404 responses are playful HTML for browsers and JSON for API clients", async () => {
  const html = notFoundResponse(new Request("https://worker.example/lost", {
    headers: { Accept: "text/html" }
  }));
  assert.equal(html.status, 404);
  assert.match(html.headers.get("Content-Type"), /^text\/html/);
  assert.match(html.headers.get("Content-Security-Policy"), /default-src 'none'/);
  const body = await html.text();
  assert.match(body, /GREETINGS PROFESSOR FALKEN\./);
  assert.match(body, /WOULD YOU LIKE TO PLAY A GAME\?/);
  assert.match(body, /ERROR 404: PAGE NOT FOUND\./);
  assert.match(body, /RETURN TO WESTMINSTER HOA/);
  assert.match(body, /prefers-reduced-motion/);
  assert.doesNotMatch(body, /<script/);

  const json = notFoundResponse(new Request("https://worker.example/api/lost", {
    headers: { Accept: "application/json" }
  }));
  assert.equal(json.status, 404);
  assert.deepEqual(await json.json(), { error: "Not Found" });
});

test("portal publishes security.txt with a canonical reporting contact", async () => {
  const env = {
    ASSETS: {
      fetch: async () => {
        throw new Error("security.txt should be handled before static assets");
      }
    }
  };
  const response = await worker.fetch(
    new Request("https://portal.example/.well-known/security.txt"),
    env
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /^text\/plain/);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  const policy = await response.text();
  assert.match(policy, /^Contact: mailto:board@westminsterhoa\.com$/m);
  assert.match(policy, /^Expires: 2027-/m);
  assert.match(policy, /^Canonical: https:\/\/westminsterhoa\.com\/\.well-known\/security\.txt$/m);

  const legacy = await worker.fetch(
    new Request("https://portal.example/security.txt"),
    env
  );
  assert.equal(legacy.status, 308);
  assert.equal(
    legacy.headers.get("Location"),
    "https://westminsterhoa.com/.well-known/security.txt"
  );
  assert.equal(
    legacy.headers.get("Strict-Transport-Security"),
    "max-age=31536000; includeSubDomains"
  );
});

test("directory Auth0 flow sends an email OTP and encrypts identity state", async t => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).href, "https://auth.westminsterhoa.com/passwordless/start");
    const body = JSON.parse(options.body);
    assert.equal(body.connection, "email");
    assert.equal(body.email, "resident@example.test");
    assert.equal(body.send, "code");
    assert.equal(body.client_id, "directory-client");
    assert.equal(body.client_secret, "client-secret");
    return Response.json({ email: body.email });
  });
  const response = await startDirectoryAuth(
    new Request("https://portal.example/auth/directory/start", {
      method: "POST",
      headers: {
        Origin: "https://portal.example",
        "CF-Connecting-IP": "192.0.2.1",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ email: "Resident@Example.Test" })
    }),
    {
      AUTH0_DOMAIN: "auth.westminsterhoa.com",
      AUTH0_CLIENT_ID: "directory-client",
      AUTH0_CLIENT_SECRET: "client-secret",
      AUTH0_SESSION_SECRET: "session-encryption-secret",
      AUTH0_CALLBACK_URL: "https://portal.example/auth/directory/callback",
      AUTH0_CONNECTION: "email",
      RATE_LIMITER: rateLimiter()
    }
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { sent: true, expiresInSeconds: 600 });
  const cookie = response.headers.get("Set-Cookie").split(";")[0];
  assert.match(cookie, /^hoa_directory_auth=/);
  assert.doesNotMatch(cookie, /resident|example/i);
  assert.equal(await directoryIdentity(
    new Request("https://portal.example/api/directory", {
      headers: { Cookie: cookie }
    }),
    { AUTH0_SESSION_SECRET: "session-encryption-secret" }
  ), null);
});

test("operational logs are structured and redact sensitive values", () => {
  const error = Object.assign(new Error("https://provider.test?token=private-value"), {
    code: "UPSTREAM_TIMEOUT"
  });
  const record = JSON.parse(formatLogRecord("error", "test.operation_failed", {
    service: "portal",
    password: "do-not-log",
    headers: { authorization: "Bearer private" },
    requestBody: { email: "resident@example.test" },
    error
  }, "2026-12-31T00:00:00.000Z").json);

  assert.deepEqual(record, {
    service: "portal",
    password: "[REDACTED]",
    headers: "[REDACTED]",
    requestBody: "[REDACTED]",
    error: { name: "Error", code: "UPSTREAM_TIMEOUT" },
    timestamp: "2026-12-31T00:00:00.000Z",
    level: "error",
    event: "test.operation_failed"
  });
  assert.doesNotMatch(JSON.stringify(record), /private-value|do-not-log|resident@example/);
});

test("builds without archive input and removes documents from old combined output", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hoa-portal-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs/index.md"), "# Independent portal");
  fs.writeFileSync(path.join(root, "zensical.toml"), '[project]\nsite_name = "Portal fixture"\n');
  fs.mkdirSync(path.join(root, "site/files"), { recursive: true });
  for (const file of ["files/old.pdf", "files_manifest.json", "repo_index.json"]) {
    fs.writeFileSync(path.join(root, "site", file), "stale");
  }
  buildPortal({ projectDir: root });
  assert.ok(fs.existsSync(path.join(root, "site/index.html")));
  assert.ok(fs.existsSync(path.join(root, "site/search.json")));
  for (const name of ["shared-files", "site/files", "site/files_manifest.json", "site/repo_index.json"]) {
    assert.equal(fs.existsSync(path.join(root, name)), false);
  }
});

test("preloads homepage font weights without preloading the native blob search request", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hoa-font-preload-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs/index.md"), "---\nis_homepage: true\n---\n# Home");
  fs.writeFileSync(path.join(root, "docs/example.md"), "# Example");
  fs.cpSync(new URL("../overrides", import.meta.url), path.join(root, "overrides"), { recursive: true });
  fs.writeFileSync(path.join(root, "zensical.toml"), `
[project]
site_name = "Font preload fixture"
nav = [{ "Home" = "index.md" }, { "Example" = "example.md" }]
[project.theme]
custom_dir = "overrides"
`);
  buildPortal({ projectDir: root });
  const home = fs.readFileSync(path.join(root, "site/index.html"), "utf8");
  const interior = fs.readFileSync(path.join(root, "site/example/index.html"), "utf8");
  for (const html of [home, interior]) {
    assert.match(html, /<link rel="preload" href="\/images\/fonts\/ibm-plex-sans-400-normal\.woff2" as="font" type="font\/woff2" crossorigin>/);
    assert.doesNotMatch(html, /<link[^>]*rel="preload"[^>]*href="[^"]*search\.json"/);
  }
  for (const weight of [500, 700]) {
    const preload = new RegExp(`<link rel="preload" href="/images/fonts/ibm-plex-sans-${weight}-normal\\.woff2" as="font" type="font/woff2" crossorigin>`);
    assert.match(home, preload);
    assert.doesNotMatch(interior, preload);
  }
});

test("homepage hero provides smaller responsive WebP variants", () => {
  const source = fs.readFileSync(new URL("../docs/index.md", import.meta.url), "utf8");
  const imageDir = fileURLToPath(new URL("../docs/assets/images/", import.meta.url));
  assert.match(source, /Landing-cinematic-480\.webp 480w/);
  assert.match(source, /Landing-cinematic-768\.webp 768w/);
  assert.match(source, /sizes="100vw"/);
  for (const width of [480, 768]) {
    const variant = path.join(imageDir, `Landing-cinematic-${width}.webp`);
    const original = path.join(imageDir, "Landing-cinematic.webp");
    assert.ok(fs.existsSync(variant));
    assert.ok(fs.statSync(variant).size < fs.statSync(original).size);
  }
});

test("every interior page has a configurable relevant documents widget at the bottom", () => {
  const nav = fs.readFileSync(new URL("../zensical.toml", import.meta.url), "utf8");
  const pages = [...nav.matchAll(/"([^"]+\.md)"/g)]
    .map(match => match[1])
    .filter(page => page !== "index.md" && page !== "data-room.md");
  assert.ok(pages.includes("directory.md"));
  for (const page of pages) {
    const source = fs.readFileSync(new URL(`../docs/${page}`, import.meta.url), "utf8");
    if (/^hide_relevant_documents:\s*true$/m.test(source)) {
      assert.doesNotMatch(source, /data-relevant-folder=/, page);
      continue;
    }
    assert.match(source, /\n## Relevant Documents\n\n<div data-relevant-folder="[^"]*"><\/div>\s*$/, page);
    assert.equal((source.match(/data-relevant-folder=/g) || []).length, 1, page);
    assert.equal((source.match(/^## Relevant Documents$/gm) || []).length, 1, page);
    assert.doesNotMatch(source, /## Documents & Resources/, page);
  }
});

test("newly scaffolded pages place relevant documents after their content", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hoa-scaffold-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "zensical.toml"), 'nav = [{ "Example" = "community/example.md" }]\n');
  execFileSync(process.execPath, [fileURLToPath(new URL("../scripts/scaffold-from-nav.mjs", import.meta.url))], { cwd: root });
  const source = fs.readFileSync(path.join(root, "docs/community/example.md"), "utf8");
  assert.match(source, /## Overview\n\n\*Content coming soon\.\*\n\n## Relevant Documents\n\n<div data-relevant-folder=""><\/div>\s*$/);
});

test("plat map builds with an accessible embed, left navigation, and no right sidebar", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hoa-plat-map-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "docs/governance"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs/index.md"), "# Home");
  fs.copyFileSync(new URL("../docs/data-room.md", import.meta.url), path.join(root, "docs/data-room.md"));
  for (const name of ["documents.md", "articles.md", "bylaws.md", "ccrs.md", "plat-map-viewer.md"]) {
    fs.copyFileSync(new URL(`../docs/governance/${name}`, import.meta.url), path.join(root, "docs/governance", name));
  }
  fs.cpSync(new URL("../overrides", import.meta.url), path.join(root, "overrides"), { recursive: true });
  const config = fs.readFileSync(new URL("../zensical.toml", import.meta.url), "utf8");
  assert.match(config, /^favicon = "\/assets\/images\/westminster-site-favicon-2026\.png"$/m);
  assert.ok(fs.existsSync(new URL("../docs/assets/images/westminster-site-favicon-2026.png", import.meta.url)));
  const theme = fs.readFileSync(new URL("../docs/assets/westminster-theme.css", import.meta.url), "utf8");
  assert.match(theme, /@media screen and \(min-width: 76em\)[\s\S]*?\.wm-header-actions \.md-search,\s*\.wm-header-actions \.md-search__button/);
  assert.doesNotMatch(theme, /@media screen and \(min-width: 76em\)[\s\S]*?html\.is-homepage \.wm-header-actions \.md-search,\s*html\.is-homepage \.wm-header-actions \.md-search__button/);
  fs.writeFileSync(path.join(root, "zensical.toml"), `
[project]
site_name = "Portal fixture"
nav = [{ "Home" = "index.md" }, { "Governance" = [{ "Governing Documents" = [
  { "Governing Documents Overview" = "governance/documents.md" },
  { "Articles of Incorporation" = "governance/articles.md" },
  { "Bylaws" = "governance/bylaws.md" },
  { "CC&Rs" = "governance/ccrs.md" },
  { "Plat Maps" = "governance/plat-map-viewer.md" }
] }] }, { "Data Room" = "data-room.md" }]
[project.theme]
name = "zensical"
custom_dir = "overrides"
favicon = "/assets/images/westminster-site-favicon-2026.png"
`);
  buildPortal({ projectDir: root });
  const html = fs.readFileSync(path.join(root, "site/governance/plat-map-viewer/index.html"), "utf8");
  assert.match(html, /classList\.add\("is-document"\)/);
  assert.match(html, /classList\.add\("has-no-toc"\)/);
  const primary = html.match(/<div[^>]*class="md-sidebar md-sidebar--primary"[^>]*>/)?.[0];
  assert.ok(primary);
  assert.doesNotMatch(primary, /\bhidden\b/);
  assert.match(html, /<div[^>]*class="md-sidebar md-sidebar--secondary"[^>]*\bhidden\b/);
  assert.match(html, /<iframe[^>]*src="https:\/\/plats\.westminsterhoa\.com\/"[^>]*title="[^"]+"[^>]*>/);
  assert.match(html, /<a[^>]*href="https:\/\/plats\.westminsterhoa\.com\/"[^>]*target="_blank"/);
  assert.match(html, /data-relevant-folder="Real Estate &amp; Property\/Site Plans and Surveys\/Final Plats and Boundaries"/);
  assert.match(html, /<h1[^>]*>Plat Maps/);
  for (const [page, folder] of [
    ["articles", "Corporate Records/Charter Documents"],
    ["bylaws", "Corporate Records/By-Laws"],
    ["ccrs", "Corporate Records/Covenants, Conditions, and Restrictions"]
  ]) {
    const built = fs.readFileSync(path.join(root, `site/governance/${page}/index.html`), "utf8");
    assert.ok(built.includes(`data-relevant-folder="${folder}"`), page);
    assert.match(built, /Governing Documents Overview/);
    assert.match(built, /Plat Maps/);
  }
  const home = fs.readFileSync(path.join(root, "site/index.html"), "utf8");
  assert.doesNotMatch(home, /classList\.add\("has-no-toc"\)/);
  for (const built of [home, fs.readFileSync(path.join(root, "site/data-room/index.html"), "utf8"), html, ...["documents", "articles", "bylaws", "ccrs"].map(page =>
    fs.readFileSync(path.join(root, `site/governance/${page}/index.html`), "utf8")
  )]) {
    const icons = [...built.matchAll(/<link\s+rel="icon"[^>]*>/g)].map(match => match[0]);
    assert.equal(icons.length, 1);
    assert.ok(icons[0].includes('href="/assets/images/westminster-site-favicon-2026.png"'));
    assert.doesNotMatch(icons[0], /media=|\.\.\/assets/);
  }
});

test("plat map pins Mapbox assets with subresource integrity", async () => {
  const response = await platMapWorker.fetch(
    new Request("https://plats.example/"),
    { MAPBOX_PUBLIC_TOKEN: "test-token" }
  );
  const html = await response.text();
  assert.match(html, /mapbox-gl\.css[^>]+integrity="sha384-GTsg/);
  assert.match(html, /mapbox-gl\.js[^>]+integrity="sha384-6n2K/);
  assert.match(html, /crossorigin="anonymous"/);
  assert.doesNotMatch(html, /document\.write/);
});

test("redirects legacy archive URLs while portal pages do not call the archive", async () => {
  const env = { ASSETS: { fetch: async () => new Response("Portal") } };
  for (const pathname of ["/files/ACC/Notes%20%231.pdf?download=1", "/files_manifest.json", "/repo_index.json"]) {
    const response = await worker.fetch(new Request(`https://portal.example${pathname}`), env);
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("Location"), `https://data.westminsterhoa.com${pathname}`);
  }
  assert.equal(await (await worker.fetch(new Request("https://portal.example/community/"), env)).text(), "Portal");
});

test("redirects legacy WordPress pages to current canonical sections", async () => {
  const env = { ASSETS: { fetch: async () => new Response("Portal") } };
  for (const [pathname, target] of [
    ["/find-us/", "/community/contact/"],
    ["/residents", "/directory/"],
    ["/submit-a-ticket/?source=old", "/community/support/?source=old"]
  ]) {
    const response = await worker.fetch(new Request(`https://portal.example${pathname}`), env);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get("Location"), `https://portal.example${target}`);
  }
});

test("canonicalizes www traffic and prevents search JSON indexing", async () => {
  const env = {
    ASSETS: {
      fetch: async request => new Response(request.url.endsWith("/search.json") ? "{}" : "Portal")
    }
  };
  const response = await worker.fetch(
    new Request("https://www.westminsterhoa.com/community/?source=old"),
    env
  );
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("Location"), "https://westminsterhoa.com/community/?source=old");
  assert.equal(
    response.headers.get("Strict-Transport-Security"),
    "max-age=31536000; includeSubDomains"
  );
  const search = await worker.fetch(new Request("https://portal.example/search.json"), env);
  assert.equal(search.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(search.headers.get("Cache-Control"), "public, max-age=0, must-revalidate");
  assert.equal(
    search.headers.get("CDN-Cache-Control"),
    "public, max-age=300, stale-while-revalidate=86400"
  );
});

test("portal caches static assets without caching HTML", async () => {
  const env = {
    ASSETS: {
      fetch: async request => new Response(new URL(request.url).pathname, {
        headers: { "Content-Type": new URL(request.url).pathname.endsWith("/")
          ? "text/html"
          : "text/plain" }
      })
    }
  };
  const asset = await worker.fetch(new Request("https://portal.example/assets/site.abcdef1234567890.css"), env);
  assert.equal(asset.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
  assert.ok(asset.headers.get("Expires"));
  const document = await worker.fetch(new Request("https://portal.example/community/"), env);
  assert.equal(document.headers.get("Cache-Control"), "private, no-store");
  const csp = document.headers.get("Content-Security-Policy");
  assert.match(csp, /default-src 'self'/);
  assert.doesNotMatch(csp, /default-src[^;]*(?:data:|blob:)/);
  assert.match(csp, /img-src 'self' data: blob:/);
  assert.doesNotMatch(csp, /img-src[^;]*https:/);
  assert.match(csp, /frame-src[^;]*https:\/\/data\.westminsterhoa\.com/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /upgrade-insecure-requests/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.equal(document.headers.get("X-Frame-Options"), "DENY");
  assert.equal(document.headers.get("X-Permitted-Cross-Domain-Policies"), "none");
  const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
  assert.ok(nonce);
  const unversioned = await worker.fetch(new Request("https://portal.example/assets/site.css"), env);
  assert.equal(unversioned.headers.get("Cache-Control"), "public, max-age=86400, must-revalidate");
});

test("portal adds the CSP nonce to inline scripts only", async () => {
  const env = {
    ASSETS: {
      fetch: async () => new Response(
        '<style data-critical-styles nonce="stale">body{color:#000}</style><script id="inline" nonce="stale">document.title="Test"</script><script src="/app.js" nonce="stale"></script><script type="application/json">{}</script>',
        { headers: { "Content-Type": "text/html" } }
      )
    }
  };
  const response = await worker.fetch(new Request("https://portal.example/test/"), env);
  const nonce = response.headers.get("Content-Security-Policy").match(/'nonce-([^']+)'/)?.[1];
  assert.ok(nonce);
  const html = await response.text();
  assert.match(html, new RegExp(`<style data-critical-styles nonce="${nonce}">`));
  assert.match(html, new RegExp(`<script id="inline" nonce="${nonce}">`));
  assert.match(html, new RegExp(`<script type="application/json" nonce="${nonce}">`));
  assert.match(html, /<script src="\/app\.js"><\/script>/);
  assert.doesNotMatch(html, /<script src="\/app\.js" nonce=/);
  assert.doesNotMatch(html, /nonce="stale"/);
  assert.equal(html.match(new RegExp(`nonce="${nonce}"`, "g"))?.length, 3);
  assert.match(
    response.headers.get("Content-Security-Policy"),
    /style-src 'self' 'nonce-[^']+' 'sha256-Nk5Tcy2HEO0\+kTtBd2KP748H4Ox254jIzqewi9hsQuY='/,
  );
  assert.doesNotMatch(response.headers.get("Content-Security-Policy"), /style-src[^;]*'unsafe-inline'/);
});

test("chat combines portal pages, documents, and public financial data with Workers AI", async () => {
  const env = {
    AI_ENABLED: "true",
    AI_DAILY_REQUEST_LIMIT: "500",
    AI_CLIENT_REQUEST_LIMIT: "10",
    RATE_LIMITER: rateLimiter({ counts: [1, 1], assertReservation: entries => {
      assert.deepEqual(entries.map(entry => entry.limit), [500, 10]);
    } }),
    AI: { run: async (model, input) => {
      assert.equal(model, "@cf/zai-org/glm-4.7-flash");
      assert.match(input.messages[0].content, /https:\/\/portal.example\/acc\//);
      assert.match(input.messages[0].content, /https:\/\/data.westminsterhoa.com\/files\/ACC\/Notes.txt/);
      assert.match(input.messages[0].content, /Public Financial Snapshot/);
      assert.match(input.messages[0].content, /Answer the resident's actual question first/);
      assert.match(input.messages[0].content, /Do not begin with "Based on public information,"/);
      assert.equal(input.chat_template_kwargs.enable_thinking, false);
      return { choices: [{ message: { content: "Based on the public excerpts, Approval guidance" } }] };
    } },
    RETRIEVAL: { fetch: async request => {
      const body = await request.json();
      assert.equal(request.url, "https://retrieval.internal/search");
      assert.deepEqual(body, {
        query: "Approval guidance Georgia Power",
        limit: 6,
        profile: "chat",
        portalOrigin: "https://portal.example"
      });
      return Response.json({ query: body.query, terms: ["approval", "guidance", "georgia", "power"], results: [
        { source: "Public Page", title: "ACC", url: "https://portal.example/acc/", text: "Approval guidance", score: 2 },
        { source: "Public Document", title: "ACC Notes", url: "https://data.westminsterhoa.com/files/ACC/Notes.txt", text: "Approval guidance", score: 2 },
        { source: "Public Financial Snapshot", title: "Public HOA Financial Snapshot 2026-12-29", url: "https://portal.example/financials_live.json", text: '{"merchant":"Georgia Power","amount":125}', score: 2 }
      ] });
    } }
  };
  const response = await onRequestPost({
    request: new Request("https://portal.example/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ text: "Approval guidance Georgia Power" }] }) }),
    env
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { text: "Approval guidance" });
});

test("chat returns authoritative financial aggregations without model interpretation", async () => {
  const aggregation = {
    source: "Public Financial Aggregation",
    title: "AT&T spending in 2026",
    url: "https://portal.example/financials_live.json",
    text: "The public financial snapshot records $481.71 in AT&T spending for 2026 across 8 transactions.",
    score: 100
  };
  const response = await onRequestPost({
    request: new Request("https://portal.example/api/chat", {
      method: "POST",
      body: JSON.stringify({
        messages: Array.from({ length: 55 }, (_, index) => ({
          role: index % 2 ? "ai" : "user",
          text: index === 54 ? "How much did we spend at AT&T this year?" : `turn ${index}`
        }))
      })
    }),
    env: {
      AI_ENABLED: "true",
      RATE_LIMITER: rateLimiter({ counts: [1, 1] }),
      AI: { run: async () => assert.fail("Financial aggregations must not be sent to AI") },
      RETRIEVAL: { fetch: async () => Response.json({ terms: ["at&t"], results: [aggregation] }) }
    }
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Assistant-Mode"), "aggregation");
  assert.deepEqual(await response.json(), {
    text: `${aggregation.text}\n\n[View the financial reports](https://portal.example/governance/financials/).`
  });
});

test("chat uses staging archive and returns Alexa-safe speech", async () => {
  const env = {
    ENVIRONMENT: "staging",
    AI_ENABLED: "true",
    AI_DAILY_REQUEST_LIMIT: "50",
    AI_CLIENT_REQUEST_LIMIT: "5",
    RATE_LIMITER: rateLimiter({ counts: [1, 1] }),
    AI: { run: async () => ({ response: "See [ACC](https://example.test/acc). **Board approved** it." }) },
    RETRIEVAL: { fetch: async request => {
      assert.equal((await request.json()).portalOrigin, "https://portal-staging.example");
      return Response.json({ terms: ["acc", "request"], results: [
        { source: "Public Page", title: "ACC", url: "https://portal-staging.example/acc/", text: "Request", score: 2 }
      ] });
    } }
  };
  const response = await onRequestPost({
    request: new Request("https://portal-staging.example/api/chat", {
      method: "POST",
      body: JSON.stringify({ channel: "alexa", messages: [{ text: "ACC request" }] })
    }),
    env
  });

  assert.equal(response.status, 200);
  assert.equal((await response.json()).text, "See ACC. Board approved it.");
});

test("chat falls back to search when AI is disabled or its daily budget is exhausted", async () => {
  const baseEnv = {
    AI: { run: async () => assert.fail("AI must remain disabled") },
    RETRIEVAL: { fetch: async () => Response.json({ terms: ["dues"], results: [
      { source: "Public Page", title: "Dues", url: "https://portal.example/community/dues/", text: "Annual dues", score: 7 }
    ] }) },
    RATE_LIMITER: rateLimiter({ allowed: false, counts: [500, 1] }),
    AI_DAILY_REQUEST_LIMIT: "500",
    AI_CLIENT_REQUEST_LIMIT: "10"
  };
  const request = new Request("https://portal.example/api/chat", {
    method: "POST",
    headers: { "CF-Connecting-IP": "192.0.2.1" },
    body: JSON.stringify({ messages: [{ text: "dues" }] })
  });
  const disabled = await onRequestPost({ request: request.clone(), env: { ...baseEnv, AI_ENABLED: "false" } });
  assert.equal(disabled.headers.get("X-Assistant-Mode"), "search");
  const exhausted = await onRequestPost({ request: request.clone(), env: { ...baseEnv, AI_ENABLED: "true" } });
  assert.equal(exhausted.headers.get("X-Assistant-Fallback"), "budget");
});

test("chat uses deterministic search without Workers AI and accepts long conversations", async () => {
  const request = new Request("https://portal.example/api/chat", {
    method: "POST",
    body: JSON.stringify({ messages: [{ text: "hello" }] })
  });
  const searchOnly = await onRequestPost({
    request: request.clone(),
    env: {
      RETRIEVAL: { fetch: async () => Response.json({ terms: ["hello"], results: [
        { source: "Public Page", title: "Hello", url: "https://portal.example/hello/", text: "hello", score: 7 }
      ] }) }
    }
  });
  assert.equal(searchOnly.status, 200);
  assert.match((await searchOnly.json()).text, /I found these public HOA resources/);
  const longConversation = await onRequestPost({
    request: new Request("https://portal.example/api/chat", {
      method: "POST",
      body: JSON.stringify({
        messages: Array.from({ length: 55 }, (_, index) => ({
          role: index % 2 ? "ai" : "user",
          text: index === 54 ? "hello" : `turn ${index}`
        }))
      })
    }),
    env: {
      RETRIEVAL: { fetch: async () => Response.json({ terms: ["hello"], results: [] }) }
    }
  });
  assert.equal(longConversation.status, 200);
  const oversized = await onRequestPost({
    request: new Request("https://portal.example/api/chat", {
      method: "POST",
      body: JSON.stringify({ messages: [{ text: "x".repeat(4001) }] })
    }),
    env: {}
  });
  assert.equal(oversized.status, 413);
});

test("chat reports unavailable archive indexes instead of silently omitting documents", async t => {
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", () => assert.fail("Do not answer using incomplete indexes"));
  const response = await onRequestPost({
    request: new Request("https://portal.example/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ text: "Approval" }] }) }),
    env: {
      AI: { run: async () => ({ response: "Should not run" }) },
      RETRIEVAL: { fetch: async () => new Response("Unavailable", { status: 503 }) }
    }
  });

  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /temporarily unavailable/);
});

test("portal proxies directory requests through the dedicated service", async () => {
  const expected = Response.json({ residents: [] });
  const request = new Request("https://portal.example/api/directory", {
    method: "POST",
    body: JSON.stringify({ password: "provided-by-resident" })
  });
  const response = await worker.fetch(request, {
    DIRECTORY: {
      fetch: async forwarded => {
        assert.equal(forwarded, request);
        return expected;
      }
    },
    ASSETS: { fetch: async () => assert.fail("Directory requests must not reach static assets") }
  });
  assert.equal(response, expected);
});

test("portal exposes Forms readiness through the service binding", async () => {
  const expected = Response.json({ service: "forms", status: "ready" });
  const response = await worker.fetch(
    new Request("https://portal.example/ready/forms"),
    {
      FORMS: {
        fetch: async request => {
          assert.equal(request.url, "https://forms.internal/ready");
          return expected;
        }
      }
    }
  );
  assert.equal(response, expected);
});

test("portal proxies form submissions through the dedicated Forms service", async () => {
  for (const pathname of ["/api/resident-listing", "/api/acc-request", "/api/community-violation"]) {
    const expected = Response.json({ success: true });
    const request = new Request(`https://portal.example${pathname}`, {
      method: "POST",
      body: JSON.stringify({ test: true })
    });
    const response = await worker.fetch(request, {
      FORMS: {
        fetch: async forwarded => {
          assert.equal(forwarded, request);
          return expected;
        }
      },
      ASSETS: { fetch: async () => assert.fail("Form requests must not reach static assets") }
    });
    assert.equal(response, expected);
  }
});

test("resident listing submissions verify Turnstile and preserve Zoho field mapping", async t => {
  let callCount = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    callCount += 1;
    const endpoint = new URL(url);
    if (callCount === 1) {
      assert.equal(endpoint.hostname, "challenges.cloudflare.com");
      assert.equal(new URLSearchParams(options.body).get("secret"), "turnstile-secret");
      return Response.json({ success: true, action: "resident_listing", hostname: "westminsterhoa.com" });
    }
    if (callCount === 2) {
      assert.equal(endpoint.hostname, "accounts.zoho.com");
      const body = new URLSearchParams(options.body);
      assert.equal(body.get("refresh_token"), "zoho-refresh");
      return Response.json({ access_token: "zoho-access" });
    }
    assert.equal(endpoint.pathname, "/forms/v1/forms/1762758000000002013/records");
    assert.equal(options.headers.Authorization, "Zoho-oauthtoken zoho-access");
    const record = JSON.parse(options.body).data;
    assert.deepEqual(record.Name, { Name_First: "Test", Name_Last: "Resident" });
    assert.equal(record.PhoneNumber, "7705550100");
    assert.equal(record.Dropdown, "Cathedral Drive");
    assert.equal(record.DecisionBox2, true);
    return Response.json({ status: "success", data: { id: "record-1" } }, { status: 201 });
  });

  const response = await handleResidentListingRequest(
    new Request("https://westminsterhoa.com/api/resident-listing", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://westminsterhoa.com" },
      body: JSON.stringify({
        firstName: "Test",
        lastName: "Resident",
        phone: "(770) 555-0100",
        email: "resident@example.test",
        lot: "12",
        streetNumber: "1005",
        streetName: "Cathedral Drive",
        smsConsent: true,
        turnstileToken: "turnstile-token"
      })
    }),
    {
      TURNSTILE_SECRET: "turnstile-secret",
      ZOHO_FORMS_CLIENT_ID: "zoho-client",
      ZOHO_FORMS_CLIENT_SECRET: "zoho-secret",
      ZOHO_FORMS_REFRESH_TOKEN: "zoho-refresh",
      ZOHO_FORMS_API_DOMAIN: "https://www.zohoapis.com"
    }
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, recordId: "record-1" });
  assert.equal(callCount, 3);
});

test("resident listing rejects invalid or unverified submissions before calling Zoho", async t => {
  t.mock.method(globalThis, "fetch", () => assert.fail("Invalid submissions must not reach external services"));
  const invalid = await handleResidentListingRequest(
    new Request("https://westminsterhoa.com/api/resident-listing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firstName: "", lastName: "", phone: "12", email: "bad", turnstileToken: "" })
    }),
    {}
  );
  assert.equal(invalid.status, 422);
  assert.deepEqual(Object.keys((await invalid.json()).fields).sort(), [
    "email", "firstName", "lastName", "phone", "turnstileToken"
  ]);
});

test("resident listing accepts the pre-cutover Workers preview hostname", async t => {
  let callCount = 0;
  t.mock.method(globalThis, "fetch", async url => {
    callCount += 1;
    if (callCount === 1) {
      return Response.json({
        success: true,
        action: "resident_listing",
        hostname: "westminster-hoa-portal.westminster-hoa.workers.dev"
      });
    }
    return callCount === 2
      ? Response.json({ access_token: "zoho-access" })
      : Response.json({ status: "success", data: { id: "record-1" } }, { status: 201 });
  });
  const response = await handleResidentListingRequest(
    new Request("https://westminster-hoa-portal.westminster-hoa.workers.dev/api/resident-listing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        firstName: "Test",
        lastName: "Resident",
        phone: "7705550100",
        email: "resident@example.test",
        turnstileToken: "turnstile-token"
      })
    }),
    {
      TURNSTILE_SECRET: "turnstile-secret",
      ZOHO_FORMS_CLIENT_ID: "zoho-client",
      ZOHO_FORMS_CLIENT_SECRET: "zoho-secret",
      ZOHO_FORMS_REFRESH_TOKEN: "zoho-refresh"
    }
  );
  assert.equal(response.status, 200);
  assert.equal(callCount, 3);
});

test("ACC requests upload attachments before creating the Zoho record", async t => {
  let callCount = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    callCount += 1;
    const endpoint = new URL(url);
    if (callCount === 1) {
      return Response.json({
        success: true,
        action: "acc_request",
        hostname: "westminster-hoa-portal.westminster-hoa.workers.dev"
      });
    }
    if (callCount === 2) return Response.json({ access_token: "zoho-access" });
    if (endpoint.hostname === "upload.zoho.com") {
      assert.equal(options.headers["x-form_id"], "1762758000000003067");
      assert.equal(options.headers["x-field_id"], "1762758000000003469");
      assert.equal(options.body.name, "drawing.pdf");
      return Response.json({ status: "success", data: { path: "/ACC/FileUpload/drawing" } });
    }
    assert.equal(endpoint.pathname, "/forms/v1/forms/1762758000000003067/records");
    const record = JSON.parse(options.body).data;
    assert.equal(record.FileUpload[0].path, "/ACC/FileUpload/drawing");
    assert.equal(record.SingleLine2, "Web Form Request");
    assert.equal(record.SingleLine3, "ACC Approval Request");
    return Response.json({ status: "success", data: { id: "acc-record-1" } }, { status: 201 });
  });
  const form = new FormData();
  form.set("email", "resident@example.test");
  form.set("firstName", "Test");
  form.set("lastName", "Resident");
  form.set("streetNumber", "1005");
  form.set("streetName", "Cathedral Drive");
  form.set("phone", "7705550100");
  form.set("description", "Test architectural request");
  form.set("startDate", "2027-01-01");
  form.set("completionDate", "2027-01-15");
  form.set("acknowledged", "true");
  form.set("turnstileToken", "turnstile-token");
  form.append("drawings", new File(["test drawing"], "drawing.pdf", { type: "application/pdf" }));
  const response = await handleAccRequest(
    new Request("https://westminster-hoa-portal.westminster-hoa.workers.dev/api/acc-request", {
      method: "POST",
      body: form
    }),
    {
      TURNSTILE_SECRET: "turnstile-secret",
      ZOHO_FORMS_CLIENT_ID: "zoho-client",
      ZOHO_FORMS_CLIENT_SECRET: "zoho-secret",
      ZOHO_FORMS_REFRESH_TOKEN: "zoho-refresh"
    }
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, recordId: "acc-record-1" });
  assert.equal(callCount, 4);
});

test("violation reports preserve anonymous and property fields in Zoho", async t => {
  let callCount = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    callCount += 1;
    if (callCount === 1) {
      return Response.json({
        success: true,
        action: "violation_report",
        hostname: "westminster-hoa-portal.westminster-hoa.workers.dev"
      });
    }
    if (callCount === 2) return Response.json({ access_token: "zoho-access" });
    const record = JSON.parse(options.body).data;
    assert.equal(record.Email, undefined);
    assert.equal(record.Number1, 1005);
    assert.equal(record.Dropdown1, "Cathedral Drive");
    assert.equal(record.Dropdown2, "Signs");
    assert.equal(record.Radio, "No");
    assert.equal(record.Radio1, "No");
    return Response.json({ status: "success", data: { id: "violation-record-1" } }, { status: 201 });
  });
  const response = await handleViolationReport(
    new Request("https://westminster-hoa-portal.westminster-hoa.workers.dev/api/community-violation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        propertyNumber: "1005",
        propertyStreet: "Cathedral Drive",
        nature: "Test anonymous violation report",
        violationDate: "2027-01-01",
        provision: "Signs",
        reportedBefore: "No",
        repeatViolation: "No",
        turnstileToken: "turnstile-token"
      })
    }),
    {
      TURNSTILE_SECRET: "turnstile-secret",
      ZOHO_FORMS_CLIENT_ID: "zoho-client",
      ZOHO_FORMS_CLIENT_SECRET: "zoho-secret",
      ZOHO_FORMS_REFRESH_TOKEN: "zoho-refresh"
    }
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, recordId: "violation-record-1" });
});

test("directory unlocks live records from the published Zoho worksheet", async t => {
  let requestCount = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requestCount += 1;
    const endpoint = new URL(url);
    if (requestCount === 1) {
      assert.equal(endpoint.hostname, "accounts.zoho.com");
      const tokenForm = new URLSearchParams(options.body);
      assert.equal(tokenForm.get("refresh_token"), "refresh");
      assert.equal(endpoint.search, "");
      return Response.json({ access_token: "sheet-token" });
    }
    assert.equal(endpoint.hostname, "sheet.zoho.com");
    const form = new URLSearchParams(options.body);
    assert.equal(form.get("worksheet_name"), "Member Directory (Update May26)");
    assert.equal(form.get("header_row"), "1");
    assert.equal(form.get("records_start_index"), "1");
    assert.equal(form.get("count"), "500");
    assert.equal(options.headers.Authorization, "Zoho-oauthtoken sheet-token");
    return Response.json({
      records: [{
        "Street Number": "1",
        "Street Name": "Crabapple Crossing",
        LOT: "Lot 1",
        "First Name": "Resident",
        "Last Name": "One",
        "First Name 2": "Resident",
        "Last Name 2": "Two",
        "Homeowner Email": "resident@example.test",
        "Homeowner Phone": "(770) 555-0100",
        "Homeowner Email 2": "resident2@example.test",
        "Homeowner 2 Phone": "(770) 555-0101"
      }]
    });
  });
  const response = await handleDirectoryRequest(
    new Request("https://portal.example/api/directory", {
      method: "POST",
      headers: { "X-Directory-Email": "resident@example.test" },
      body: JSON.stringify({ resume: true })
    }),
    {
      AUTH0_DIRECTORY_ENFORCED: "true",
      DIRECTORY_PASSWORD: "community-password",
      ZOHO_REFRESH_TOKEN: "refresh",
      ZOHO_CLIENT_ID: "client",
      ZOHO_CLIENT_SECRET: "secret",
      ZOHO_SHEET_WORKBOOK_ID: "workbook",
      RATE_LIMITER: rateLimiter()
    }
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Set-Cookie"), /^hoa_directory=/);
  assert.equal(response.headers.get("Cache-Control"), "no-store, private");
  assert.equal(response.headers.get("CDN-Cache-Control"), "no-store");
  assert.deepEqual((await response.json()).residents, [{
    name: "Resident One & Resident Two",
    address: "1 Crabapple Crossing",
    lot: "Lot 1",
    email: "resident@example.test",
    phone: "(770) 555-0100",
    email2: "resident2@example.test",
    phone2: "(770) 555-0101"
  }]);
});

test("directory session probes do not count as password attempts", async () => {
  const response = await handleDirectoryRequest(
    new Request("https://portal.example/api/directory", {
      method: "POST",
      body: JSON.stringify({ password: "", resume: true })
    }),
    {
      DIRECTORY_PASSWORD: "community-password",
      RATE_LIMITER: {
        getByName: () => assert.fail("Session probes must not access rate-limit state")
      }
    }
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Directory session not found." });
});

test("directory denies password attempts when the atomic limiter is exhausted", async () => {
  const response = await handleDirectoryRequest(
    new Request("https://portal.example/api/directory", {
      method: "POST",
      headers: { "CF-Connecting-IP": "192.0.2.1" },
      body: JSON.stringify({ password: "__invalid_contract_canary__" })
    }),
    {
      DIRECTORY_PASSWORD: "community-password",
      RATE_LIMITER: rateLimiter({ allowed: false, counts: [10] })
    }
  );
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "300");
});

test("directory accepts canonical cutover origins but rejects unrelated sites", async () => {
  const env = {
    DIRECTORY_PASSWORD: "community-password",
    PUBLIC_ORIGIN: "https://westminsterhoa.com",
    PUBLIC_ORIGINS: "https://www.westminsterhoa.com,https://westminster-hoa-portal.westminster-hoa.workers.dev"
  };
  for (const origin of [
    "https://westminsterhoa.com",
    "https://www.westminsterhoa.com",
    "https://westminster-hoa-portal.westminster-hoa.workers.dev"
  ]) {
    const response = await handleDirectoryRequest(new Request(
      "https://directory.example/api/directory",
      {
        method: "POST",
        headers: { Origin: origin },
        body: JSON.stringify({ password: "__invalid_contract_canary__" })
      }
    ), { ...env, RATE_LIMITER: rateLimiter() });
    assert.equal(response.status, 401);
  }
  const rejected = await handleDirectoryRequest(new Request(
    "https://directory.example/api/directory",
    {
      method: "POST",
      headers: { Origin: "https://attacker.example" },
      body: JSON.stringify({ password: "__invalid_contract_canary__" })
    }
  ), env);
  assert.equal(rejected.status, 403);
});

test("event collector normalizes and deduplicates upcoming local events", () => {
  const source = {
    id: "milton",
    name: "City of Milton",
    url: "https://www.miltonga.gov/residents/calendar"
  };
  const now = new Date("2026-12-28T12:00:00-05:00").getTime();
  const events = normalizeEvents([
    {
      title: "Community Market",
      start: "Saturday, January 9, 2027 9:00 AM",
      location: "Crabapple Green",
      url: "/Home/Components/Calendar/Event/1/18"
    },
    {
      title: "City Hall Closed for Holiday",
      start: "Friday, January 1, 2027"
    },
    {
      title: "Community Market",
      start: "Saturday, January 9, 2027 9:00 AM",
      location: "Crabapple Green",
      url: "/Home/Components/Calendar/Event/1/18"
    },
    {
      title: "Past Event",
      start: "Saturday, December 1, 2026 9:00 AM",
      location: "Milton"
    }
  ], source, now);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, "Community Market");
  assert.equal(events[0].location, "Crabapple Green");
  assert.equal(events[0].url, "https://www.miltonga.gov/Home/Components/Calendar/Event/1/18");
  assert.deepEqual(sortEvents(events).map(event => event.title), ["Community Market"]);

  const awesome = normalizeEvents([{
    title: "Morning Market",
    start: "December 28 @ 8:30 am - 1:00 pm",
    location: "Alpharetta"
  }], {
    id: "awesome-alpharetta",
    name: "Awesome Alpharetta",
    url: "https://www.awesomealpharetta.com/calendar/"
  }, now);
  assert.equal(awesome[0].start, "2026-12-28T13:30:00.000Z");

  const nextYear = normalizeEvents([{
    title: "New Year Market",
    start: "January 9, 9:00 AM",
    location: "Crabapple Green"
  }], {
    id: "milton",
    name: "City of Milton",
    url: "https://www.miltonga.gov/residents/calendar"
  }, now);
  assert.equal(nextYear[0].start, "2027-01-09T14:00:00.000Z");

  const alpharetta = normalizeEvents([{
    id: "feed-event",
    title: "City Council Meeting",
    start: "2027-01-04T23:30:00Z",
    end: "2027-01-05T01:00:00Z",
    location: "City Hall"
  }], {
    id: "alpharetta",
    name: "City of Alpharetta",
    url: "https://www.alpharetta.ga.us/city-events"
  }, now);
  assert.equal(alpharetta[0].start, "2027-01-04T23:30:00.000Z");
  assert.equal(alpharetta[0].end, "2027-01-05T01:00:00.000Z");
});

test("iCalendar feed serializes stable events with escaped and folded lines", async () => {
  const generatedAt = new Date("2026-12-31T12:34:56Z");
  const event = {
    id: "milton:annual-market",
    title: "Community Market, Food & Fun; " + "Neighborhood ".repeat(12),
    start: "2027-01-09T14:00:00.000Z",
    end: null,
    location: "Crabapple Green, Alpharetta",
    source: "City of Milton",
    url: "https://www.miltonga.gov/calendar/annual-market"
  };
  const calendar = createCalendar([event], generatedAt);
  assert.match(calendar, /^BEGIN:VCALENDAR\r\nVERSION:2.0\r\n/);
  assert.match(calendar, /UID:milton:annual-market@westminsterhoa\.com\r\n/);
  assert.match(calendar, /DTSTAMP:20261231T123456Z\r\n/);
  assert.match(calendar, /DTSTART:20270109T140000Z\r\nDTEND:20270109T150000Z\r\n/);
  assert.match(calendar, /\\, Food & Fun\\;/);
  assert.ok(calendar.endsWith("END:VCALENDAR\r\n"));
  for (const line of calendar.split("\r\n").filter(Boolean)) {
    assert.ok(new TextEncoder().encode(line).length <= 75);
  }
  assert.equal(escapeText("a,b;c\nnext\\line"), "a\\,b\\;c\\nnext\\\\line");
  assert.equal(formatTimestamp("2027-01-09T14:00:00.000Z"), "20270109T140000Z");
  assert.ok(foldLine("DESCRIPTION:é".repeat(10)).includes("\r\n "));

  const payload = { events: [event], refreshedAt: generatedAt.toISOString(), sources: {} };
  const env = { EVENTS_CACHE: { get: async key => key === "latest" ? payload : null } };
  const response = await eventsWorker.fetch(
    new Request("https://events.example/calendar.ics"),
    env,
    { waitUntil() {} }
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "text/calendar; charset=utf-8");
  assert.match(response.headers.get("Cache-Control"), /stale-while-revalidate/);
  assert.match(await response.text(), /BEGIN:VCALENDAR/);
});

test("news page exposes the live calendar subscription without replacing event downloads", () => {
  const source = fs.readFileSync(new URL("../docs/community/news.md", import.meta.url), "utf8");
  const script = fs.readFileSync(new URL("../docs/assets/community-events.js", import.meta.url), "utf8");
  assert.match(source, /href="webcal:\/\/events\.westminsterhoa\.com\/calendar\.ics"/);
  assert.match(source, /data-feed-url="https:\/\/events\.westminsterhoa\.com\/calendar\.ics"/);
  assert.match(
    source,
    /<svg width="16" height="16"[^>]+fill="none"[^>]+stroke="currentColor"/,
  );
  assert.match(source, /Subscribe to calendar/);
  assert.match(script, /downloadCalendarEvent/);
  assert.match(script, /Add to calendar/);
});
