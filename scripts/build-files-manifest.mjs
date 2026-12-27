import fs from "node:fs";
import path from "node:path";

const SOURCE_DIR = "shared-files";
const DEST_DIR = "site/files";
const MANIFEST_PATH = "site/files_manifest.json";
const REPO_INDEX_PATH = "site/repo_index.json";
const TEXT_EXTS = new Set([".md", ".txt", ".csv", ".json", ".yml", ".yaml", ".py", ".js", ".sh", ".toml"]);

const manifest = {};
const searchEntries = [];

function scanFolder(currentRelPath = "") {
  const fullDir = path.join(SOURCE_DIR, currentRelPath);
  if (!fs.existsSync(fullDir)) return;
  const items = [];
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const relPath = currentRelPath ? `${currentRelPath}/${entry.name}` : entry.name;
    const fullSrc = path.join(SOURCE_DIR, relPath);
    const fullDest = path.join(DEST_DIR, relPath);
    if (entry.isDirectory()) {
      fs.mkdirSync(fullDest, { recursive: true });
      items.push({ name: entry.name, type: "folder", path: relPath });
      scanFolder(relPath);
    } else {
      fs.mkdirSync(path.dirname(fullDest), { recursive: true });
      fs.copyFileSync(fullSrc, fullDest);
      const stats = fs.statSync(fullSrc);
      const ext = path.extname(entry.name).toLowerCase();
      const publicUrl = `/files/${relPath.split("/").map(encodeURIComponent).join("/")}`;
      items.push({
        name: entry.name,
        type: "file",
        ext: ext.replace(".", "") || "file",
        size: stats.size,
        url: publicUrl
      });
      if (TEXT_EXTS.has(ext)) {
        searchEntries.push({
          title: `Shared File: ${relPath}`,
          url: publicUrl,
          text: fs.readFileSync(fullSrc, "utf8").slice(0, 6000)
        });
      }
    }
  }
  items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "folder" ? -1 : 1));
  manifest[currentRelPath] = items;
}

scanFolder("");

const R2_BASE = ["https:/", ["archive", "westminsterhoa.com"].join(".")].join("/");
const STATIC_R2_TIFFS = [
  { folder: "Plat Maps", name: "Plat_Map_1.tiff", size: 145000000, url: `${R2_BASE}/Plat_Map_1.tiff` },
  { folder: "Plat Maps", name: "Plat_Map_2.tiff", size: 150000000, url: `${R2_BASE}/Plat_Map_2.tiff` },
  { folder: "Plat Maps", name: "Plat_Map_3.tiff", size: 140000000, url: `${R2_BASE}/Plat_Map_3.tiff` },
  { folder: "Plat Maps", name: "Plat_Map_4.tiff", size: 160000000, url: `${R2_BASE}/Plat_Map_4.tiff` },
  { folder: "Plat Maps", name: "Plat_Map_5.tiff", size: 155000000, url: `${R2_BASE}/Plat_Map_5.tiff` }
];

for (const item of STATIC_R2_TIFFS) {
  manifest[item.folder] = manifest[item.folder] || [];
  manifest[item.folder].push({ name: item.name, type: "file", ext: "tiff", size: item.size, url: item.url });
  manifest[item.folder].sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "folder" ? -1 : 1));
}

fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest));
fs.writeFileSync(REPO_INDEX_PATH, JSON.stringify({ files: searchEntries }));
console.log(`Built manifest for ${Object.keys(manifest).length} folders and ${searchEntries.length} searchable files.`);
