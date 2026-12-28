import fs from "node:fs";
import path from "node:path";

const toml = fs.readFileSync("zensical.toml", "utf8");
const navStart = toml.search(/\bnav\s*=\s*\[/);
const navSection = navStart !== -1 ? toml.slice(navStart) : "";
const entryRegex = /\{\s*"([^"]+)"\s*=\s*"([^"]+\.md)"\s*\}/g;

const SKIP_FILES = new Set(["index.md", "data-room.md", "directory.md"]);
const SECTION_LABELS = {
  community: "Community",
  acc: "Architectural Control",
  governance: "Governance",
  legal: "Legal"
};

let created = 0;

for (const match of navSection.matchAll(entryRegex)) {
  const [, title, relPath] = match;
  if (SKIP_FILES.has(relPath)) continue;

  const fullPath = path.join("docs", relPath);
  if (fs.existsSync(fullPath)) continue;

  const topFolder = relPath.split("/")[0];
  const eyebrow = SECTION_LABELS[topFolder] || "Community";

  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const stub = `---
title: ${title}
---

<div class="wm-page-eyebrow"><a href="/">Home</a> &gt; ${eyebrow}</div>

# ${title}

## Relevant Documents

<div data-relevant-folder=""></div>

*Introductory summary coming soon.*

## Overview

*Content coming soon.*

`;
  fs.writeFileSync(fullPath, stub);
  console.log(`Created: ${fullPath}`);
  created++;
}

console.log(`Done. Generated ${created} new stub page(s) from zensical.toml.`);
