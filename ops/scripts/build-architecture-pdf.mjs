import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve("ops/architecture");
const outputRoot = path.join(root, "export");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "whoa-architecture-"));
const documents = [
  "architecture.md",
  "hld.md",
  "lld.md",
  "workers-icd.md",
  "pipelines-icd.md",
  "security.md",
  "runbooks.md"
];

fs.mkdirSync(outputRoot, { recursive: true });
let diagram = 0;
function renderMermaid(markdown) {
  return markdown.replace(/```mermaid\n([\s\S]*?)```/g, (_match, source) => {
    diagram += 1;
    const input = path.join(work, `diagram-${diagram}.mmd`);
    const output = path.join(work, `diagram-${diagram}.png`);
    fs.writeFileSync(input, source);
    execFileSync("npx", [
      "-y", "@mermaid-js/mermaid-cli@11.12.0",
      "-i", input, "-o", output, "-b", "transparent"
    ], { stdio: "inherit" });
    const png = fs.readFileSync(output).toString("base64");
    return `<figure class="diagram"><img alt="Architecture diagram" src="data:image/png;base64,${png}"></figure>`;
  });
}

const sections = documents.map(file => {
  const markdown = fs.readFileSync(path.join(root, file), "utf8");
  return renderMermaid(`\n<div class="document-section">\n\n${markdown}\n\n</div>\n`);
});
const combined = `# Westminster HOA Unified Architecture\n\n` +
  `**Version:** ${new Date().toISOString().slice(0, 10)}  \n` +
  `**Scope:** Cloudflare Workers, public MCP, RAG, AI, Data Room, OCR, ` +
  `Vectorize, financial publication, Alexa+ prework, monitoring, releases, ` +
  `security, and operations.\n\n` +
  `> This document is generated from the final architecture files in ` +
  `\`ops/architecture\`. Mermaid diagrams are embedded as printable SVGs.\n\n` +
  sections.join("\n<div class=\"page-break\"></div>\n");
const unifiedPath = path.join(outputRoot, "unified-architecture.md");
fs.writeFileSync(unifiedPath, combined);

const css = `
@page { size: Letter; margin: 0.6in 0.55in 0.65in; @bottom-center { content: counter(page); color: #666; font-size: 8pt; } }
* { box-sizing: border-box; }
body { font: 9.2pt Arial, sans-serif; line-height: 1.42; color: #16212b; }
h1 { color: #0b3c5d; font-size: 24pt; border-bottom: 3px solid #4f89ad; padding-bottom: 8px; }
h2 { color: #0b3c5d; font-size: 16pt; margin-top: 22px; break-after: avoid; }
h3 { color: #245c78; font-size: 12pt; break-after: avoid; }
pre, code { font-family: Menlo, Consolas, monospace; font-size: 8pt; }
pre { background: #f4f6f7; padding: 10px; white-space: pre-wrap; border: 1px solid #d7e0e5; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; font-size: 8.2pt; }
th, td { border: 1px solid #cbd5db; padding: 5px 6px; text-align: left; vertical-align: top; }
th { background: #e8f0f4; }
blockquote { border-left: 4px solid #4f89ad; margin: 10px 0; padding: 6px 12px; background: #f5f9fb; }
.diagram { margin: 18px 0; break-inside: avoid; text-align: center; }
.diagram img { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.page-break { break-before: page; }
.document-section { break-before: auto; }
a { color: #176b93; text-decoration: none; }
`;
const html = path.join(work, "unified.html");
const python = `
from markdown import markdown
from pathlib import Path
source = Path(${JSON.stringify(unifiedPath)}).read_text()
body = markdown(source, extensions=["tables", "fenced_code"])
Path(${JSON.stringify(html)}).write_text("""<!doctype html><html><head><meta charset='utf-8'><style>${css}</style></head><body>""" + body + "</body></html>")
`;
execFileSync("python3", ["-c", python], { stdio: "inherit" });
execFileSync(path.join(process.env.HOME, "Library/Python/3.14/bin/weasyprint"), [
  html, path.join(outputRoot, "Westminster-HOA-Unified-Architecture.pdf")
], { stdio: "inherit" });
console.log(`Generated ${path.join(outputRoot, "Westminster-HOA-Unified-Architecture.pdf")}`);
