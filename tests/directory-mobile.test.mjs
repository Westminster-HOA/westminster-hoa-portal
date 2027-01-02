import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [markup, css] = await Promise.all([
  readFile("docs/directory.md", "utf8"),
  readFile("docs/assets/westminster-theme.css", "utf8")
]);

test("directory rows expose labels for the mobile card layout", () => {
  assert.match(markup, />\s*Sign out\s*</);
  assert.doesNotMatch(markup, />\s*Lock Directory\s*</);
  for (const label of [
    "Household / Resident",
    "Street Address",
    "Lot / Unit",
    "Contact"
  ]) {
    assert.match(markup, new RegExp(`data-label="${label}"`));
  }
});

test("mobile directory stacks the status header and converts rows to cards", () => {
  assert.match(css, /\.directory-roster-placeholder\.hidden,[\s\S]*?display: none !important;/);
  assert.match(
    css,
    /@media \(max-width: 699px\)[\s\S]*?\.directory-access-card--unlocked\s*\{[\s\S]*?grid-template-columns: 42px minmax\(0, 1fr\);/
  );
  assert.match(
    css,
    /@media \(max-width: 699px\)[\s\S]*?\.directory-access-card--unlocked \.directory-lock-button\s*\{[\s\S]*?grid-column: 1 \/ -1;[\s\S]*?justify-self: end;[\s\S]*?width: auto;/
  );
  assert.match(
    css,
    /@media \(max-width: 699px\)[\s\S]*?\.directory-table thead\s*\{[\s\S]*?display: none;/
  );
  assert.match(
    css,
    /@media \(max-width: 699px\)[\s\S]*?\.directory-table,[\s\S]*?min-width: 0;/
  );
  assert.match(
    css,
    /@media \(max-width: 699px\)[\s\S]*?\.directory-table td::before\s*\{[\s\S]*?content: attr\(data-label\);/
  );
  assert.doesNotMatch(css, /@media \(max-width: 699px\)[\s\S]*?\.directory-table\s*\{\s*min-width: 720px;/);
});
