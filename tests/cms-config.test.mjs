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

  assert.equal(files.length, 9);
  assert.ok(files.every(file => file.type === "file"));
  assert.ok(files.every(file => file.path.startsWith("docs/")));
  assert.ok(files.every(file => file.operations === false));
  assert.ok(files.every(file => file.fields.some(field => field.name === "body")));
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

