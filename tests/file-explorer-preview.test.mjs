import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.style = {};
    this.hidden = false;
    this.isConnected = true;
    if (tagName === "iframe") this.contentDocument = { head: new Element("head"), body: new Element("body") };
  }
  append(...nodes) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this);
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  focus() {}
  showModal() { this.open = true; }
  close() {
    this.open = false;
    this.listeners.close?.();
  }
}

function find(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.children) {
    const result = find(child, predicate);
    if (result) return result;
  }
}

function setup(fetch, renderAsync, timers = { setTimeout, clearTimeout }) {
  const document = {
    body: new Element("body"),
    head: new Element("head"),
    readyState: "loading",
    createElement: tag => new Element(tag),
    addEventListener() {},
    activeElement: new Element("button")
  };
  const window = { JSZip: {}, docx: { renderAsync } };
  const context = {
    window, document, fetch, URL, AbortController, ...timers,
    location: { origin: "https://portal.example" },
    console: { error() {} }
  };
  const source = fs.readFileSync(new URL("../docs/assets/file-explorer.js", import.meta.url), "utf8")
    .replace("  function createModal() {", "  window.createTestModal = function createModal() {");
  vm.runInNewContext(source, context);
  const modal = window.createTestModal();
  const dialog = find(document.body, node => node.tagName === "dialog");
  const body = find(dialog, node => node.className === "cfw-modal-body");
  const file = {
    name: "Example.docx", ext: "docx", path: "Example.docx",
    url: "https://data.westminsterhoa.com/files/Example.docx", size: 12, external: false
  };
  return { modal, dialog, body, file };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

test("DOCX previews fetch directly and render inside a script-disabled modal frame", async () => {
  const calls = [];
  const data = new ArrayBuffer(4);
  const { modal, dialog, body, file } = setup(
    async url => {
      calls.push(url);
      return { ok: true, arrayBuffer: async () => data };
    },
    async (...args) => { calls.push(args); }
  );
  modal.open([file], file, "https://github.com/example/archive");
  await tick();
  const frame = find(body, node => node.tagName === "iframe");
  assert.equal(dialog.open, true);
  assert.equal(frame.attributes.sandbox, "allow-same-origin");
  assert.equal(frame.hidden, true);
  await frame.listeners.load();
  assert.equal(frame.hidden, false);
  assert.equal(calls[0], file.url);
  assert.equal(calls[1][0], data);
  assert.equal(calls[1][1], frame.contentDocument.body);
  assert.equal(calls[1][3].renderAltChunks, false);
});

test("DOCX load errors show a download fallback", async () => {
  const { modal, body, file } = setup(async () => ({ ok: false, status: 404 }), async () => {});
  modal.open([file], file, "https://github.com/example/archive");
  await tick();
  const alert = find(body, node => node.attributes.role === "alert");
  assert.ok(alert);
  assert.ok(find(alert, node => node.attributes["aria-label"] === `Download ${file.name}`));
});

test("closing a pending DOCX preview prevents stale rendering", async () => {
  let resolveFetch;
  let rendered = false;
  const { modal, body, file } = setup(
    () => new Promise(resolve => { resolveFetch = resolve; }),
    async () => { rendered = true; }
  );
  modal.open([file], file, "https://github.com/example/archive");
  modal.close();
  resolveFetch({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });
  await tick();
  assert.equal(body.children.length, 0);
  assert.equal(rendered, false);
});

test("a stalled DOCX preview times out and offers a download", async () => {
  let onTimeout;
  const { modal, body, file } = setup(
    () => new Promise(() => {}),
    async () => {},
    { setTimeout: callback => { onTimeout = callback; return 1; }, clearTimeout() {} }
  );
  modal.open([file], file, "https://github.com/example/archive");
  onTimeout();
  const alert = find(body, node => node.attributes.role === "alert");
  assert.ok(alert);
  assert.match(find(alert, node => node.tagName === "p").textContent, /timed out/);
  assert.ok(find(alert, node => node.attributes["aria-label"] === `Download ${file.name}`));
});
