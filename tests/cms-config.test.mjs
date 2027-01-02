import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";

const yamlSource = await readFile(".pages.yml", "utf8");
const config = JSON.parse(execFileSync(
  "python3",
  ["-c", "import json,sys,yaml; print(json.dumps(yaml.safe_load(sys.stdin.read())))"],
  { input: yamlSource, encoding: "utf8" }
));

test("Pages CMS exposes only fixed public content and blocks structural operations", () => {
  const files = [];
  const visit = entries => {
    for (const entry of entries) {
      if (entry.type === "group") visit(entry.items);
      else files.push(entry);
    }
  };
  visit(config.content);

  assert.equal(files.length, 29);
  assert.ok(files.every(file => file.type === "file"));
  assert.ok(files.every(file => file.path.startsWith("docs/")));
  assert.ok(files.every(file => file.operations === false));
  assert.ok(files.every(file => file.fields.some(field => field.name === "body")));

  const navigableMarkdown = [
    "docs/CMS-FORMATTING-GUIDE.md",
    "docs/index.md",
    "docs/community/index.md",
    "docs/community/news.md",
    "docs/community/amenities.md",
    "docs/community/services.md",
    "docs/community/new-residents.md",
    "docs/directory.md",
    "docs/community/dues.md",
    "docs/community/contact.md",
    "docs/community/support.md",
    "docs/acc/index.md",
    "docs/acc/standards.md",
    "docs/acc/resources.md",
    "docs/acc/submit-request.md",
    "docs/governance/index.md",
    "docs/governance/meetings.md",
    "docs/governance/documents.md",
    "docs/governance/articles.md",
    "docs/governance/bylaws.md",
    "docs/governance/ccrs.md",
    "docs/governance/plat-map-viewer.md",
    "docs/governance/financials.md",
    "docs/legal/index.md",
    "docs/legal/privacy.md",
    "docs/legal/cookies.md",
    "docs/legal/wireless-internet.md",
    "docs/legal/terms.md",
    "docs/data-room.md"
  ].sort();
  assert.deepEqual(files.map(file => file.path).sort(), navigableMarkdown);
  assert.ok(config.content.every(group =>
    group.label !== "HOA operations"
  ));
  const help = config.content[0];
  assert.equal(help.label, "Editor help");
  assert.ok(help.fields.every(field => field.readonly !== true));
  assert.equal(help.operations, false);
});

test("Pages CMS navigation matches the public site hierarchy", () => {
  assert.deepEqual(
    config.content.map(item => item.label),
    ["Editor help", "Home", "Community", "Architectural Control", "Governance", "Legal", "Data Room"]
  );
  const community = config.content.find(item => item.name === "community");
  assert.deepEqual(
    community.items.map(item => item.label),
    ["Neighborhood", "Resident Services"]
  );
  const governance = config.content.find(item => item.name === "governance");
  assert.deepEqual(
    governance.items.map(item => item.label),
    [
      "Board of Directors",
      "Meetings & Minutes",
      "Governing Documents",
      "Budgets & Financial Reports"
    ]
  );
});

test("Pages CMS previews managed images and limits uploads to WebP", () => {
  assert.equal(config.media[0].input, "docs/assets/images");
  assert.equal(config.media[0].output, "https://westminsterhoa.com/assets/images");
  assert.deepEqual(config.media[0].extensions, ["webp"]);
  assert.equal(config.media[0].maxsize, "2MB");
  assert.equal(config.settings.cache, false);
});

test("Pages CMS homepage uses absolute public image URLs", async () => {
  const homepage = await readFile("docs/index.md", "utf8");
  const imageTags = [...homepage.matchAll(/<img\b[^>]*>/g)].map(match => match[0]);
  assert.equal(imageTags.length, 5);
  for (const imageTag of imageTags) {
    const src = imageTag.match(/\bsrc="([^"]+)"/)?.[1];
    assert.match(src, /^https:\/\/westminsterhoa\.com\/assets\/images\//);
    assert.doesNotMatch(src, /^\//);
    const srcset = imageTag.match(/\bsrcset="([^"]+)"/)?.[1];
    if (srcset) {
      const candidates = srcset.split(",").map(candidate => candidate.trim().split(/\s+/)[0]);
      assert.ok(candidates.every(candidate =>
        candidate.startsWith("https://westminsterhoa.com/assets/images/")
      ));
    }
  }
  assert.doesNotMatch(homepage, /(?:src|srcset)="assets\/images\//);
});

test("Pages CMS publication requires a reason and targets a dedicated workflow", () => {
  const action = config.actions.find(item => item.name === "request_publication");
  assert.ok(action);
  assert.equal(action.workflow, "cms-publish-request.yml");
  assert.equal(action.ref, "main");
  const reason = action.fields.find(field => field.name === "reason");
  assert.ok(reason);
  assert.equal(reason.required, true);
});

test("Pages CMS keeps configuration hidden and commits as the editor", () => {
  assert.equal(config.settings.config, false);
  assert.equal(config.settings.commit.identity, "user");
  assert.equal(config.settings.content.merge, true);
  assert.equal(config.settings.site.branches["cms-content"].environment, "staging");
});

