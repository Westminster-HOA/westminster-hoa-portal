import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const workerDirectory = fileURLToPath(new URL("../", import.meta.url));
const projectDirectory = path.resolve(workerDirectory, "../..");
const zensicalPath = path.join(projectDirectory, "zensical.toml");
const clientDirectory = path.join(workerDirectory, "dist/client");

export function readSiteBranding(source) {
  const name = source.match(/site_name\s*=\s*"([^"]+)"/)?.[1];
  const favicon = source.match(/\bfavicon\s*=\s*"([^"]+)"/)?.[1];
  if (!name) throw new Error("site_name was not found in zensical.toml.");
  if (!favicon) throw new Error("theme favicon was not found in zensical.toml.");
  return { name, favicon };
}

export function brandText(source, siteName) {
  const productName = `${siteName} Content Editor`;
  return source
    .replaceAll("Pages CMS", productName)
    .replaceAll(
      "The open-source CMS for GitHub repositories.",
      `Authorized content editor for ${siteName}.`
    )
    .replaceAll(
      "https://app.pagescms.org/images/social-card.png",
      `https://edit.westminsterhoa.com/favicon.ico`
    );
}

function dashboardLockdownScript() {
  return `<script data-cms-hoapolicy>
(() => {
  const hideTemplateEntryPoints = () => {
    for (const heading of document.querySelectorAll("h2")) {
      if (heading.textContent.trim() !== "Start a new site") continue;
      const section = heading.closest("section") || heading.parentElement?.parentElement;
      if (section) {
        section.style.setProperty("display", "none", "important");
        section.setAttribute("aria-hidden", "true");
      }
    }
    for (const button of document.querySelectorAll("button")) {
      if (button.textContent.trim() === "Browse templates") {
        button.style.setProperty("display", "none", "important");
        button.setAttribute("tabindex", "-1");
        button.setAttribute("aria-hidden", "true");
      }
    }
  };
  hideTemplateEntryPoints();
  new MutationObserver(hideTemplateEntryPoints).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
})();
</script>`;
}

export function applyCmsBranding({
  projectRoot = projectDirectory,
  workerRoot = workerDirectory
} = {}) {
  const toml = fs.readFileSync(path.join(projectRoot, "zensical.toml"), "utf8");
  const branding = readSiteBranding(toml);
  const outputDirectory = path.join(workerRoot, "dist/client");
  const docsRoot = path.join(projectRoot, "docs");
  const faviconSource = path.join(docsRoot, branding.favicon.replace(/^\//, ""));
  const fallbackFavicon = path.join(docsRoot, "favicon.ico");
  const brandCssPath = path.join(workerRoot, "scripts/brand-cms.css");
  const brandCss = fs.readFileSync(brandCssPath, "utf8");
  const brandCssVersion = createHash("sha256").update(brandCss).digest("hex").slice(0, 12);

  if (!fs.existsSync(outputDirectory)) {
    throw new Error("Pages CMS client output does not exist. Run pagescms build first.");
  }

  const indexPath = path.join(outputDirectory, "index.html");
  let index = fs.readFileSync(indexPath, "utf8");
  index = brandText(index, branding.name)
    .replace(
      '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
      '<link rel="icon" href="/favicon.ico" />'
    )
    .replace(
      "</head>",
      `<link rel="stylesheet" href="/brand-cms.css?v=${brandCssVersion}" />\n${dashboardLockdownScript()}\n</head>`
    );
  fs.writeFileSync(indexPath, index);

  const assetsDirectory = path.join(outputDirectory, "assets");
  for (const entry of fs.readdirSync(assetsDirectory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
    const file = path.join(assetsDirectory, entry.name);
    const source = fs.readFileSync(file, "utf8");
    const branded = brandText(source, branding.name);
    if (branded !== source) fs.writeFileSync(file, branded);
  }

  const sourceIco = fs.existsSync(faviconSource) && path.extname(faviconSource) === ".ico"
    ? faviconSource
    : fallbackFavicon;
  if (!fs.existsSync(sourceIco)) {
    throw new Error("The shared site favicon is missing.");
  }
  fs.copyFileSync(sourceIco, path.join(outputDirectory, "favicon.ico"));

  const siteFaviconPng = path.join(
    docsRoot,
    "assets/images/westminster-site-favicon-2026.png"
  );
  if (fs.existsSync(siteFaviconPng)) {
    fs.copyFileSync(siteFaviconPng, path.join(outputDirectory, "images/email-logo.png"));
  }

  fs.writeFileSync(path.join(outputDirectory, "brand-cms.css"), brandCss);

  const fontDirectory = path.join(outputDirectory, "fonts");
  fs.mkdirSync(fontDirectory, { recursive: true });
  for (const weight of ["400", "500", "700"]) {
    const filename = `ibm-plex-sans-${weight}-normal.woff2`;
    fs.copyFileSync(
      path.join(docsRoot, "images/fonts", filename),
      path.join(fontDirectory, filename)
    );
  }

  return branding;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(applyCmsBranding()));
}
