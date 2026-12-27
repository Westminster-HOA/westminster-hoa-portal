import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TEXT_EXTS = new Set([".md", ".txt", ".csv", ".json", ".yml", ".yaml", ".py", ".js", ".sh", ".toml"]);
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const R2_BASE = "https://data.westminsterhoa.com";
const STATIC_R2_TIFFS = Array.from({ length: 5 }, (_, index) => ({
  name: `Plat_Map_${index + 1}.tiff`,
  type: "file",
  ext: "tiff",
  size: null,
  external: true,
  url: `${R2_BASE}/Plat_Map_${index + 1}.tiff`
}));

export function buildFilesManifest({ sourceDir = "shared-files", siteDir = "site" } = {}) {
  if (!fs.existsSync(sourceDir) || !fs.lstatSync(sourceDir).isDirectory()) {
    throw new Error(`Missing document directory: ${sourceDir}. Run the initial Drive sync and portal checkout first.`);
  }
  const manifest = Object.create(null);
  const searchEntries = [];
  const copies = [];

  function scanFolder(currentRelPath = "") {
    const items = [];
    for (const entry of fs.readdirSync(path.join(sourceDir, currentRelPath), { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "Thumbs.db") continue;
      const relPath = currentRelPath ? `${currentRelPath}/${entry.name}` : entry.name;
      const fullSrc = path.join(sourceDir, relPath);
      if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not supported: ${relPath}`);
      if (entry.isDirectory()) {
        items.push({ name: entry.name, type: "folder", path: relPath });
        scanFolder(relPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ext === ".tif" || ext === ".tiff") continue;
        const { size } = fs.statSync(fullSrc);
        if (size > MAX_ASSET_BYTES) {
          throw new Error(`${relPath} is ${size} bytes, exceeding the 25 MiB asset limit. Move it to R2 before publishing.`);
        }
        const publicUrl = `/files/${relPath.split("/").map(encodeURIComponent).join("/")}`;
        items.push({
          name: entry.name,
          type: "file",
          path: relPath,
          ext: ext.slice(1) || "file",
          size,
          url: publicUrl,
          external: false
        });
        copies.push({ fullSrc, relPath });
        if (TEXT_EXTS.has(ext)) {
          searchEntries.push({
            title: `Shared File: ${relPath}`,
            url: publicUrl,
            text: fs.readFileSync(fullSrc, "utf8").slice(0, 6000)
          });
        }
      }
    }
    manifest[currentRelPath] = items;
  }

  scanFolder();

  function ensureFolder(folder) {
    if (Object.hasOwn(manifest, folder)) return;
    const segments = folder.split("/");
    const name = segments.pop();
    const parent = segments.join("/");
    ensureFolder(parent);
    if (manifest[parent].some(item => item.name === name)) {
      throw new Error(`A file conflicts with the R2 folder: ${folder}`);
    }
    manifest[parent].push({ name, type: "folder", path: folder, external: true });
    manifest[folder] = [];
  }

  const r2ManifestPath = path.join(sourceDir, ".r2-files.json");
  if (fs.existsSync(r2ManifestPath)) {
    const r2Manifest = JSON.parse(fs.readFileSync(r2ManifestPath, "utf8"));
    if (!r2Manifest || !Array.isArray(r2Manifest.files)) throw new Error("Invalid R2 document manifest.");
    for (const file of r2Manifest.files) {
      if (!file || typeof file.path !== "string" || file.path.includes("\\") ||
          file.path.split("/").some(segment => !segment || segment.startsWith(".")) ||
          !Number.isSafeInteger(file.size) || file.size <= MAX_ASSET_BYTES ||
          !/^[a-f0-9]{64}$/.test(file.sha256)) {
        throw new Error("Invalid oversized document metadata in the R2 manifest.");
      }
      const parts = file.path.split("/");
      const name = parts.pop();
      const folder = parts.join("/");
      ensureFolder(folder);
      if (manifest[folder].some(item => item.name === name)) {
        throw new Error(`Duplicate local/R2 document: ${file.path}`);
      }
      manifest[folder].push({
        name,
        type: "file",
        path: file.path,
        ext: path.extname(name).slice(1).toLowerCase() || "file",
        size: file.size,
        external: true,
        url: `${R2_BASE}/files/${file.path.split("/").map(encodeURIComponent).join("/")}`
      });
    }
  }
  ensureFolder("Plat Maps");
  manifest["Plat Maps"].push(...STATIC_R2_TIFFS);
  for (const items of Object.values(manifest)) {
    items.sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === "folder" ? -1 : 1);
  }

  const destDir = path.join(siteDir, "files");
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  for (const { fullSrc, relPath } of copies) {
    const fullDest = path.join(destDir, relPath);
    fs.mkdirSync(path.dirname(fullDest), { recursive: true });
    fs.copyFileSync(fullSrc, fullDest);
  }
  fs.writeFileSync(path.join(siteDir, "files_manifest.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(siteDir, "repo_index.json"), JSON.stringify({ files: searchEntries }));
  console.log(`Built manifest for ${Object.keys(manifest).length} folders and ${searchEntries.length} searchable files.`);
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  buildFilesManifest();
}
