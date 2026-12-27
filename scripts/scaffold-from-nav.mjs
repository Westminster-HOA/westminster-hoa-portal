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
  const eyebrow = SECTION_LABELS[topFolder] || "Westminster at Crabapple";

  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const stub = `---
title: ${title}
---

<div style="font-size:0.72rem;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:var(--md-primary-fg-color,#4051b5);margin-bottom:0.35rem;">Westminster at Crabapple • ${eyebrow}</div>

# ${title}

*Introductory summary coming soon.*

## Overview

*Content coming soon.*

## Documents & Resources

<!-- Optional: Uncomment and set folder path to embed a scoped Cloudflare File Explorer widget
<div id="page-files"></div>
<script>
  window.CloudflareFileWidget = window.CloudflareFileWidget || { _queue: [], mount(c) { this._queue.push(c); } };
  CloudflareFileWidget.mount({ target: "#page-files", folder: "" });
</script>
-->
`;
  fs.writeFileSync(fullPath, stub);
  console.log(`Created: ${fullPath}`);
  created++;
}

console.log(`Done. Generated ${created} new stub page(s) from zensical.toml.`);
