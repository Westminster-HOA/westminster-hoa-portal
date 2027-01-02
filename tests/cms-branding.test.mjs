import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  brandText,
  readSiteBranding
} from "../workers/cms/scripts/brand-cms.mjs";

test("CMS branding is sourced from the Zensical site configuration", async () => {
  const branding = readSiteBranding(await readFile("zensical.toml", "utf8"));
  assert.equal(branding.name, "Westminster at Crabapple");
  assert.equal(branding.favicon, "/assets/images/westminster-site-favicon-2026.png");
});

test("CMS title and metadata use the site name instead of Pages CMS", () => {
  const branded = brandText(
    "<title>Pages CMS</title><p>Sign in to Pages CMS</p>",
    "Westminster at Crabapple"
  );
  assert.match(branded, /Westminster at Crabapple Content Editor/);
  assert.doesNotMatch(branded, /Pages CMS/);
});

test("CMS brand stylesheet reuses the portal font and core design tokens", async () => {
  const css = await readFile("workers/cms/scripts/brand-cms.css", "utf8");
  assert.match(css, /IBM Plex Sans/);
  assert.match(css, /--primary: var\(--wm-ui-primary\)/);
  assert.match(css, /--border: var\(--wm-ui-border\)/);
  assert.match(css, /--wm-ui/);
});

test("CMS build removes new-site and template entry points", async () => {
  const script = await readFile("workers/cms/scripts/brand-cms.mjs", "utf8");
  assert.match(script, /Start a new site/);
  assert.match(script, /Browse templates/);
  assert.match(script, /MutationObserver/);
  assert.match(script, /brand-cms\.css\?v=/);
  assert.match(script, /createHash/);
});
