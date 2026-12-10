"use strict";
// Checks over the whole extension: manifest wiring and a few rules every file must follow.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const EXT = path.join(ROOT, "extension");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if ([".git", "node_modules"].includes(d.name)) return [];
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

const manifest = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8"));

test("manifest points at files that exist", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  const files = [
    manifest.background.service_worker,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    "src/app.html"
  ];
  for (const f of files) assert.ok(fs.existsSync(path.join(EXT, f)), f + " is missing");
});

test("scripts loaded by the worker and the extension pages exist", () => {
  const worker = fs.readFileSync(path.join(EXT, "src/background.js"), "utf8");
  const imported = [...worker.matchAll(/importScripts\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  assert.ok(imported.length >= 3);
  for (const f of imported) assert.ok(fs.existsSync(path.join(EXT, "src", f)), f);
  for (const page of ["src/options.html", "src/app.html"]) {
    const html = fs.readFileSync(path.join(EXT, page), "utf8");
    for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^(https?:|#)/.test(ref)) continue;
      assert.ok(fs.existsSync(path.join(EXT, "src", ref)), page + " -> " + ref);
    }
    assert.ok(!/<script[^>]*>\s*[^<\s]/.test(html), page + ": no inline scripts (MV3 blocks them)");
  }
});

test("permissions stay minimal", () => {
  assert.deepEqual(manifest.permissions.sort(), ["storage", "unlimitedStorage"]);
  assert.deepEqual(manifest.host_permissions.sort(), ["https://api.themoviedb.org/*", "https://www.omdbapi.com/*"]);
});

test("nothing runs on or reads from Netflix", () => {
  assert.equal(manifest.content_scripts, undefined, "no content scripts");
  assert.ok(!JSON.stringify(manifest).includes("netflix.com"), "no Netflix host in the manifest");
  for (const f of sources.filter((x) => x.startsWith(EXT) && x.endsWith(".js"))) {
    const s = fs.readFileSync(f, "utf8");
    // the only Netflix address allowed is a plain search link the user clicks
    const hosts = [...s.matchAll(/https?:\/\/[^"'\s]*netflix\.com[^"'\s]*/g)].map((m) => m[0]);
    for (const h of hosts) assert.equal(h, "https://www.netflix.com/search?q=", path.relative(ROOT, f));
    assert.ok(!/chrome\.scripting|executeScript/.test(s), path.relative(ROOT, f) + " injects scripts");
  }
});

const sources = walk(ROOT).filter((f) => /\.(js|json|html|css|md|py|yml|txt)$/.test(f) || path.basename(f) === "LICENSE");

test("no unsafe DOM or code loading in the extension", () => {
  for (const f of sources.filter((x) => x.startsWith(EXT) && x.endsWith(".js"))) {
    const s = fs.readFileSync(f, "utf8");
    for (const bad of [/\.innerHTML\s*=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /\beval\(/, /new Function\(/, /document\.write/])
      assert.ok(!bad.test(s), path.relative(ROOT, f) + " uses " + bad);
  }
});

test("no em-dashes and nothing that looks like a real key", () => {
  for (const f of sources) {
    const s = fs.readFileSync(f, "utf8");
    const rel = path.relative(ROOT, f);
    assert.ok(!s.includes(String.fromCharCode(0x2014)), rel + " has an em-dash");
    if (rel === path.join("tests", "repo.test.js")) continue;
    assert.ok(!/apikey=[0-9a-f]{8}\b/i.test(s), rel + " has an OMDb key");
    assert.ok(!/\b[0-9a-f]{32}\b/.test(s), rel + " has something shaped like a TMDB key");
    assert.ok(!/eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]+/.test(s), rel + " has a token");
  }
});

test("store limits: the Chrome Web Store rejects a longer name or summary", () => {
  assert.ok(manifest.name.length <= 75, "name is at most 75 characters");
  assert.ok(manifest.short_name.length <= 12, "short_name is at most 12 characters");
  assert.ok(manifest.description.length <= 132, "description is at most 132 characters, it is " + manifest.description.length);
});
