import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildFilesManifest } from "./build-files-manifest.mjs";

const PROJECT_DIR = fileURLToPath(new URL("../", import.meta.url));
const DATA_ROOM_REPO = "https://github.com/justin-lelacheur/westminster-hoa-data-room.git";

export function fetchDataRoom({ repoUrl = DATA_ROOM_REPO, destination = path.join(PROJECT_DIR, "shared-files") } = {}) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "hoa-data-room-"));
  try {
    const checkout = path.join(temporary, "checkout");
    execFileSync("git", ["clone", "--depth", "1", "--branch", "main", "--", repoUrl, checkout], { stdio: "inherit" });
    const source = path.join(checkout, "shared-files");
    const r2Manifest = path.join(checkout, "r2-files.json");
    const hasSource = fs.existsSync(source);
    if ((hasSource && !fs.lstatSync(source).isDirectory()) || (!hasSource && !fs.existsSync(r2Manifest))) {
      throw new Error("The data-room repository has no shared-files directory. Run its initial Drive sync first.");
    }
    fs.rmSync(destination, { recursive: true, force: true });
    if (hasSource) fs.cpSync(source, destination, { recursive: true, verbatimSymlinks: true });
    else fs.mkdirSync(destination, { recursive: true });
    if (fs.existsSync(r2Manifest)) {
      fs.copyFileSync(r2Manifest, path.join(destination, ".r2-files.json"));
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 1 && args[0] === "--local")) {
    throw new Error("Usage: node scripts/build.mjs [--local]");
  }
  process.chdir(PROJECT_DIR);
  if (!args.includes("--local")) fetchDataRoom();
  if (!fs.existsSync("shared-files")) {
    throw new Error("No shared-files directory is available for the build.");
  }
  execFileSync("python3", ["-m", "zensical", "build"], { stdio: "inherit" });
  buildFilesManifest();
}
