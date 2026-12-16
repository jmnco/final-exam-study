import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const cards = readFileSync(new URL("../src/cards.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));

test("phone shell uses a covered viewport, safe areas, and dynamic height", () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="manifest"/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(css, /100dvh/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.match(css, /overflow-x:\s*clip/);
  assert.match(css, /max\(16px,\s*1em\)/);
});

test("phone section switcher and stacked answers are in the stylesheet", () => {
  assert.match(css, /max-width:\s*960px/);
  assert.match(css, /\.module-short\s*\{\s*display:\s*inline/);
  assert.match(css, /\.tiles\s*\{\s*grid-template-columns:\s*1fr/);
  assert.match(css, /min-height:\s*48px/);
});

test("flashcards accept a horizontal swipe and the worker prefers the network", () => {
  assert.match(cards, /pointerup/);
  assert.match(cards, /Swipe for another card/);
  const fetchAt = sw.indexOf("await fetch(request)");
  const cacheAt = sw.indexOf("cache.match");
  assert.ok(fetchAt > -1 && cacheAt > fetchAt);
  assert.ok(sw.indexOf("/assets/cram/") < sw.indexOf("cache.put"));
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.icons.length >= 2, true);
});
