import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROJECT_DIR = fileURLToPath(new URL("../", import.meta.url));
export function buildPortal({ projectDir = PROJECT_DIR } = {}) {
  execFileSync("python3", ["-m", "zensical", "build"], { cwd: projectDir, stdio: "inherit" });
  // Zensical's incremental output can retain documents from the old combined build.
  for (const name of ["files", "files_manifest.json", "repo_index.json"]) {
    fs.rmSync(path.join(projectDir, "site", name), { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 1 && args[0] === "--local")) {
    throw new Error("Usage: node scripts/build.mjs [--local]");
  }
  buildPortal();
}
