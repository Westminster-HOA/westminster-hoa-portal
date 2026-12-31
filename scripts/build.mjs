import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const PROJECT_DIR = fileURLToPath(new URL("../", import.meta.url));

function inlineCriticalStyles(projectDir) {
  const siteDir = path.join(projectDir, "site");
  const styles = [
    path.join(siteDir, "assets/stylesheets/modern/main.40d3fdbb.min.css"),
    path.join(siteDir, "stylesheets/fonts.css"),
    path.join(siteDir, "assets/westminster-theme.css")
  ].filter(file => fs.existsSync(file)).map(file => {
    let css = fs.readFileSync(file, "utf8");
    if (file.endsWith("fonts.css")) {
      css = css.replaceAll('url("../images/fonts/', 'url("/images/fonts/');
    }
    return css;
  });
  if (styles.length < 3) return;

  const linkPatterns = [
    /<link rel="stylesheet" href="[^"]*assets\/stylesheets\/modern\/main\.40d3fdbb\.min\.css"[^>]*>\s*/,
    /<link rel="stylesheet" href="[^"]*stylesheets\/fonts\.css"[^>]*>\s*/,
    /<link rel="stylesheet" href="[^"]*assets\/westminster-theme\.css[^"]*"[^>]*>\s*/
  ];
  const style = `<style data-critical-styles>${styles.join("\n")}</style>\n`;
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(file);
      } else if (entry.name.endsWith(".html")) {
        let html = fs.readFileSync(file, "utf8");
        const hasAllStyles = linkPatterns.every(pattern => pattern.test(html));
        if (!hasAllStyles) continue;
        for (const pattern of linkPatterns) html = html.replace(pattern, "");
        html = html.replace("</head>", `${style}</head>`);
        fs.writeFileSync(file, html);
      }
    }
  };
  visit(siteDir);
}

function removeNoIndexPagesFromSitemap(projectDir) {
  const sitemapPath = path.join(projectDir, "site", "sitemap.xml");
  if (!fs.existsSync(sitemapPath)) return;
  const noIndexRoutes = new Set();
  const docsDir = path.join(projectDir, "docs");
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(file);
      } else if (entry.name.endsWith(".md")) {
        const source = fs.readFileSync(file, "utf8");
        const frontMatter = source.match(/^---\n([\s\S]*?)\n---/);
        if (!frontMatter || !/^robots:\s*.*noindex/im.test(frontMatter[1])) continue;
        const relative = path.relative(docsDir, file).replaceAll(path.sep, "/");
        const route = relative === "index.md"
          ? ""
          : relative.replace(/(?:\/index)?\.md$/, "/");
        noIndexRoutes.add(route);
      }
    }
  };
  visit(docsDir);
  if (!noIndexRoutes.size) return;
  let sitemap = fs.readFileSync(sitemapPath, "utf8");
  for (const route of noIndexRoutes) {
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    sitemap = sitemap.replace(
      new RegExp(`<url>\\s*<loc>https://westminsterhoa\\.com/${escaped}</loc>[\\s\\S]*?</url>\\s*`, "g"),
      ""
    );
  }
  fs.writeFileSync(sitemapPath, sitemap);
}

function createGzipAssets(projectDir) {
  const siteDir = path.join(projectDir, "site");
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(file);
      } else if (/\.(?:css|html|js|json|svg|txt)$/.test(entry.name) && !entry.name.endsWith(".gz")) {
        fs.writeFileSync(`${file}.gz`, gzipSync(fs.readFileSync(file), { level: 9 }));
      }
    }
  };
  visit(siteDir);
}

export function buildPortal({ projectDir = PROJECT_DIR } = {}) {
  execFileSync("python3", ["-m", "zensical", "build"], { cwd: projectDir, stdio: "inherit" });
  // Zensical's incremental output can retain documents from the old combined build.
  for (const name of ["files", "files_manifest.json", "repo_index.json"]) {
    fs.rmSync(path.join(projectDir, "site", name), { recursive: true, force: true });
  }
  inlineCriticalStyles(projectDir);
  removeNoIndexPagesFromSitemap(projectDir);
  createGzipAssets(projectDir);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 1 && args[0] === "--local")) {
    throw new Error("Usage: node scripts/build.mjs [--local]");
  }
  buildPortal();
}
