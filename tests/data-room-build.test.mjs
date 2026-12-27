import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { buildFilesManifest, MAX_ASSET_BYTES } from "../scripts/build-files-manifest.mjs";
import { fetchDataRoom } from "../scripts/build.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hoa-build-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceDir = path.join(root, "shared-files");
  const siteDir = path.join(root, "site");
  fs.mkdirSync(sourceDir);
  return { root, sourceDir, siteDir };
}

function write(root, name, content = "Fixture document") {
  const destination = path.join(root, name);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, content);
}

test("missing sync input fails instead of publishing an empty archive", t => {
  const { root, siteDir } = fixture(t);
  assert.throws(() => buildFilesManifest({ sourceDir: path.join(root, "missing"), siteDir }), /initial Drive sync/);
  assert.equal(fs.existsSync(siteDir), false);
});

test("copies encoded files, truncates search text, excludes TIFFs and connects the R2 folder", t => {
  const config = fixture(t);
  write(config.sourceDir, "ACC/Notes & #1.txt", "x".repeat(6100));
  write(config.sourceDir, "a.pdf", "%PDF fixture");
  write(config.sourceDir, "scan.TIFF");
  write(config.sourceDir, "scan.tIf");
  write(config.sourceDir, ".hidden");
  write(config.sourceDir, "Thumbs.db");
  const manifest = buildFilesManifest(config);
  assert.deepEqual(manifest[""].map(item => item.name), ["ACC", "Plat Maps", "a.pdf"]);
  assert.equal(manifest.ACC[0].url, "/files/ACC/Notes%20%26%20%231.txt");
  assert.equal(manifest.ACC[0].path, "ACC/Notes & #1.txt");
  assert.equal(fs.readFileSync(path.join(config.siteDir, "files/ACC/Notes & #1.txt"), "utf8").length, 6100);
  assert.equal(fs.existsSync(path.join(config.siteDir, "files/scan.TIFF")), false);
  const index = JSON.parse(fs.readFileSync(path.join(config.siteDir, "repo_index.json")));
  assert.equal(index.files.length, 1);
  assert.equal(index.files[0].text.length, 6000);
  assert.equal(manifest["Plat Maps"].length, 5);
  assert.equal(manifest["Plat Maps"][0].url, "https://data.westminsterhoa.com/Plat_Map_1.tiff");
  assert.equal(manifest["Plat Maps"][0].external, true);
});

test("merges R2 entries with existing PDF plats without duplicating the folder", t => {
  const config = fixture(t);
  write(config.sourceDir, "Plat Maps/Overview.pdf");
  const manifest = buildFilesManifest(config);
  assert.equal(manifest[""].filter(item => item.path === "Plat Maps").length, 1);
  assert.equal(manifest["Plat Maps"].length, 6);
  assert.equal(manifest["Plat Maps"][0].name, "Overview.pdf");
});

test("merges uploaded oversized documents and creates their missing parent folders", t => {
  const config = fixture(t);
  write(config.sourceDir, ".r2-files.json", JSON.stringify({ files: [{
    path: "Finance/Expenses/Large & scanned.pdf",
    size: MAX_ASSET_BYTES + 1,
    sha256: "a".repeat(64)
  }] }));
  const manifest = buildFilesManifest(config);
  assert.ok(manifest[""].some(item => item.path === "Finance"));
  assert.ok(manifest.Finance.some(item => item.path === "Finance/Expenses"));
  assert.equal(manifest["Finance/Expenses"][0].url, "https://data.westminsterhoa.com/files/Finance/Expenses/Large%20%26%20scanned.pdf");
  assert.equal(manifest["Finance/Expenses"][0].external, true);
  assert.equal(fs.existsSync(path.join(config.siteDir, "files/.r2-files.json")), false);
});

test("rejects invalid R2 paths and local/R2 duplicates instead of publishing broken links", t => {
  const config = fixture(t);
  const entry = { path: "../outside.pdf", size: MAX_ASSET_BYTES + 1, sha256: "a".repeat(64) };
  write(config.sourceDir, ".r2-files.json", JSON.stringify({ files: [entry] }));
  assert.throws(() => buildFilesManifest(config), /Invalid oversized document metadata/);
  entry.path = "same.pdf";
  write(config.sourceDir, "same.pdf");
  write(config.sourceDir, ".r2-files.json", JSON.stringify({ files: [entry] }));
  assert.throws(() => buildFilesManifest(config), /Duplicate local\/R2 document/);
});

test("accepts exactly 25 MiB but rejects one byte over before replacing published assets", t => {
  const config = fixture(t);
  const file = path.join(config.sourceDir, "large.pdf");
  const descriptor = fs.openSync(file, "w");
  fs.ftruncateSync(descriptor, MAX_ASSET_BYTES);
  fs.closeSync(descriptor);
  buildFilesManifest(config);
  assert.equal(fs.statSync(path.join(config.siteDir, "files/large.pdf")).size, MAX_ASSET_BYTES);
  fs.truncateSync(file, MAX_ASSET_BYTES + 1);
  assert.throws(() => buildFilesManifest(config), /large\.pdf.*25 MiB/);
  assert.equal(fs.statSync(path.join(config.siteDir, "files/large.pdf")).size, MAX_ASSET_BYTES);
});

test("rebuilding removes files deleted from the source", t => {
  const config = fixture(t);
  write(config.sourceDir, "removed.txt");
  buildFilesManifest(config);
  fs.unlinkSync(path.join(config.sourceDir, "removed.txt"));
  const manifest = buildFilesManifest(config);
  assert.equal(fs.existsSync(path.join(config.siteDir, "files/removed.txt")), false);
  assert.equal(manifest[""].some(item => item.name === "removed.txt"), false);
});

test("rejects symlinks rather than copying files outside the mirror", t => {
  const config = fixture(t);
  write(config.root, "outside.txt");
  fs.symlinkSync(path.join(config.root, "outside.txt"), path.join(config.sourceDir, "linked.txt"));
  assert.throws(() => buildFilesManifest(config), /Symbolic links.*linked\.txt/);
});

function repository(root, files) {
  const repo = path.join(root, "data-repo");
  fs.mkdirSync(repo);
  execFileSync("git", ["init", "-b", "main", repo], { stdio: "pipe" });
  for (const [name, content] of Object.entries(files)) write(repo, name, content);
  execFileSync("git", ["-C", repo, "add", "."], { stdio: "pipe" });
  execFileSync("git", [
    "-C", repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-m",
    "Test fixture\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>"
  ], { stdio: "pipe" });
  return pathToFileURL(repo).href;
}

test("fetches the data repo main branch and replaces stale local files without copying metadata", t => {
  const config = fixture(t);
  const repoUrl = repository(config.root, {
    "README.md": "Not a public document asset",
    "shared-files/ACC/form.txt": "Synced from fixture repository",
    "r2-files.json": '{"files":[]}'
  });
  write(config.sourceDir, "stale.txt");
  fetchDataRoom({ repoUrl, destination: config.sourceDir });
  assert.equal(fs.readFileSync(path.join(config.sourceDir, "ACC/form.txt"), "utf8"), "Synced from fixture repository");
  assert.equal(fs.existsSync(path.join(config.sourceDir, "stale.txt")), false);
  assert.equal(fs.existsSync(path.join(config.sourceDir, "README.md")), false);
  assert.equal(fs.existsSync(path.join(config.sourceDir, ".git")), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(config.sourceDir, ".r2-files.json"))), { files: [] });
  const manifest = buildFilesManifest(config);
  assert.equal(manifest.ACC[0].url, "/files/ACC/form.txt");
});

test("a repository with no initial sync fails without erasing existing input", t => {
  const config = fixture(t);
  const repoUrl = repository(config.root, { "README.md": "Not synced yet" });
  write(config.sourceDir, "existing.txt");
  assert.throws(() => fetchDataRoom({ repoUrl, destination: config.sourceDir }), /initial Drive sync/);
  assert.equal(fs.existsSync(path.join(config.sourceDir, "existing.txt")), true);
});

test("supports a synced repository containing only R2 documents", t => {
  const config = fixture(t);
  const repoUrl = repository(config.root, { "r2-files.json": JSON.stringify({ files: [{
    path: "Large.pdf", size: MAX_ASSET_BYTES + 1, sha256: "a".repeat(64)
  }] }) });
  fetchDataRoom({ repoUrl, destination: config.sourceDir });
  const manifest = buildFilesManifest(config);
  assert.equal(manifest[""].find(item => item.name === "Large.pdf").url, "https://data.westminsterhoa.com/files/Large.pdf");
});
