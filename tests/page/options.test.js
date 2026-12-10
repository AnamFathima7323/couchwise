// Every feature of the settings page, through the real page in a fake browser: keys and
// country, the key test, catalogue download, history import, rebuild, delete, expired
// histories, catalogue refresh, clearing the cache and wiping everything.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");

const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };
const DAY = 86400000;

function open(storage, routeOpts) {
  return H.open("options.html", { storage, routes: F.routes(routeOpts) });
}

/** Netflix's "Download all" file: episodes of two shows, a film, and a title TMDB does not know. */
const CSV = [
  "Title,Date",
  ...Array.from({ length: 12 }, (_, k) => `"Title 1: Season 1: Episode ${k + 1}","${(k % 9) + 1}/11/2026"`),
  ...Array.from({ length: 4 }, (_, k) => `"Title 3: Season 2: Episode ${k + 1}","${k + 2}/10/2026"`),
  `"Title 4","3/9/2026"`,
  `"Nothing Like This","3/9/2026"`
].join("\n");

async function importCsv(p, name, text) {
  p.$("csv-name").value = name;
  const file = { name: "NetflixViewingHistory.csv", size: text.length, text: async () => text };
  Object.defineProperty(p.$("csv-file"), "files", { value: [file], configurable: true });
  p.$("csv-file").dispatchEvent(new p.window.Event("change"));
  await p.submit("csv-form");
  await p.settle(200);
}

const profileNames = (p) => [...p.$("profiles").querySelectorAll(".profile b")].map((b) => b.textContent);
const button = (p, row, label) => [...[...p.$("profiles").querySelectorAll(".profile")].find((r) => r.querySelector("b").textContent === row).querySelectorAll("button")].find((b) => b.textContent === label);

test("opens with saved keys, every country named, and the saved one chosen", async () => {
  const p = await open({ settings: SETTINGS });
  assert.equal(p.$("tmdb").value, SETTINGS.tmdbKey);
  assert.equal(p.$("omdb").value, SETTINGS.omdbKey);
  assert.equal(p.$("region").value, "AE");
  const codes = p.options("region");
  assert.ok(codes.length > 200, "every country");
  assert.ok(!codes.includes("EU") && !codes.includes("UN"), "no groupings that are not countries");
  const labels = p.optionLabels("region");
  assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b)), "A to Z by name");
  assert.match(p.text("profiles"), /No profiles imported yet/);
  assert.match(p.text("usage"), /OMDb lookups today: 0 of \d+\. Catalogue: not loaded yet\./);
  assert.deepEqual(p.errors, []);
});

test("Show and Hide reveal the keys", async () => {
  const p = await open({ settings: SETTINGS });
  const btn = p.document.querySelector('[data-reveal="tmdb"]');
  assert.equal(p.$("tmdb").type, "password");
  await p.click(btn);
  assert.equal(p.$("tmdb").type, "text");
  assert.equal(btn.textContent, "Hide");
  await p.click(btn);
  assert.equal(p.$("tmdb").type, "password");
});

test("saving working keys tests them and downloads the catalogue for the country", async () => {
  const p = await open({});
  p.$("tmdb").value = " " + SETTINGS.tmdbKey + " ";
  p.$("omdb").value = SETTINGS.omdbKey;
  p.$("region").value = "AE";
  await p.submit("keys-form");
  await p.settle(200);
  assert.equal(p.text("keys-status"), "Both keys work.");
  const { settings, catalogue } = await p.storage.get(["settings", "catalogue"]);
  assert.equal(settings.tmdbKey, SETTINGS.tmdbKey, "spaces around a pasted key are trimmed");
  assert.equal(catalogue.region, "AE");
  assert.equal(catalogue.items.length, F.COUNT);
  assert.match(p.text("build-status"), /\S/);
  assert.match(p.text("usage"), new RegExp("Catalogue: " + F.COUNT + " titles on Netflix in AE"));
  assert.deepEqual(settings.services, [F.NETFLIX], "Netflix is ticked to start with");
  assert.deepEqual(p.errors, []);
});

test("key problems are named; a bad OMDb key still lets TMDB work", async () => {
  let p = await open({});
  await p.submit("keys-form");
  assert.equal(p.text("keys-status"), "OMDb key missing. TMDB key missing.");
  assert.match(p.$("keys-status").className, /error/);

  p = await open({}, { omdbBadKey: true });
  p.$("tmdb").value = SETTINGS.tmdbKey;
  p.$("omdb").value = "wrong123";
  await p.submit("keys-form");
  await p.settle(200);
  assert.match(p.text("keys-status"), /^OMDb: The OMDb key was rejected/);
  assert.ok((await p.storage.get("catalogue")).catalogue, "the catalogue needs only TMDB");

  p = await open({}, { fail: { "/configuration": 401 } });
  p.$("tmdb").value = "bad";
  p.$("omdb").value = SETTINGS.omdbKey;
  await p.submit("keys-form");
  await p.settle(200);
  assert.match(p.text("keys-status"), /TMDB: /);
  assert.equal((await p.storage.get("catalogue")).catalogue, undefined, "no download with a broken TMDB key");
});

test("importing a history builds a profile, keeps the history and clears the form", async () => {
  const p = await open({ settings: SETTINGS, catalogue: F.storedCatalogue() });
  await importCsv(p, "Me", CSV);
  assert.deepEqual(profileNames(p), ["Me"]);
  const { profiles } = await p.storage.get("profiles");
  const me = Object.values(profiles)[0];
  assert.equal(me.name, "Me");
  assert.equal(me.stats.titles, 4, "episodes are grouped into their shows");
  assert.ok(me.watched["tv:101"] >= 12, "Title 1 counted with its 12 episodes");
  const hist = await p.storage.get("history:" + me.id);
  assert.equal(hist["history:" + me.id].rows.length, 18);
  assert.match(p.text("profiles"), /\d+ of 4 titles matched, \d+ picks\. Built .* for AE\./);
  assert.match(p.text("profiles"), /Leans towards /);
  assert.equal(p.$("csv-name").value, "", "the form is cleared after a good import");
  assert.match(p.text("build-status"), /Done: Me has \d+ picks/);
  assert.deepEqual(p.errors, []);
});

test("import problems: no name, a wrong file, an empty file, no TMDB key, a failed build", async () => {
  let p = await open({ settings: SETTINGS, catalogue: F.storedCatalogue() });
  await importCsv(p, "", CSV);
  assert.equal((await p.storage.get("profiles")).profiles, undefined, "nothing without a name");
  await importCsv(p, "Me", "Name,When\nx,y");
  assert.match(p.dialogs.alerts.pop(), /needs "Title" and "Date" columns/);
  await importCsv(p, "Me", "Title,Date\n");
  assert.match(p.dialogs.alerts.pop(), /No rows found/);

  p = await open({ settings: { ...SETTINGS, tmdbKey: "" } });
  await importCsv(p, "Me", CSV);
  assert.match(p.dialogs.alerts.pop(), /Add your TMDB key first/);

  p = await open({ settings: SETTINGS }, { fail: { "/discover/": 500 } });
  await importCsv(p, "Me", CSV);
  assert.match(p.$("build-status").className, /error/);
  assert.equal(p.$("csv-name").value, "Me", "the form stays filled in after a failed build");
});

test("rebuild keeps the same profile; delete asks first", async () => {
  const p = await open({ settings: SETTINGS, catalogue: F.storedCatalogue() });
  await importCsv(p, "Me", CSV);
  await importCsv(p, "Home", CSV.split("\n").slice(0, 6).join("\n"));
  assert.deepEqual(profileNames(p), ["Home", "Me"]);
  const before = Object.keys((await p.storage.get("profiles")).profiles).sort();
  await p.click(button(p, "Me", "Rebuild"));
  await p.settle(200);
  assert.deepEqual(Object.keys((await p.storage.get("profiles")).profiles).sort(), before, "no duplicate after a rebuild");

  p.dialogs.confirm = false;
  await p.click(button(p, "Home", "Delete"));
  assert.deepEqual(profileNames(p), ["Home", "Me"], "cancel keeps it");
  p.dialogs.confirm = true;
  await p.click(button(p, "Home", "Delete"));
  await p.settle();
  assert.deepEqual(profileNames(p), ["Me"]);
  const all = await p.storage.get(null);
  assert.ok(!Object.keys(all).some((k) => k.startsWith("history:home")), "its history is deleted too");
});

test("an expired profile is removed on open, rebuilt from its kept history", async () => {
  const p = await open({
    settings: SETTINGS,
    catalogue: F.storedCatalogue(),
    profiles: { me: { ...F.PROFILES.me, builtAt: Date.now() - 150 * DAY } },
    "history:me": { name: "Me", rows: [{ title: "Title 1: Season 1: Episode 1", date: "2026-11-01" }], ratings: [] }
  });
  await p.settle(200);
  // opening the page refreshes expired histories straight away
  const { profiles } = await p.storage.get("profiles");
  assert.ok(profiles && profiles.me, "rebuilt under the same id");
  assert.ok(Date.now() - profiles.me.builtAt < DAY);
  assert.deepEqual(p.errors, []);
});

test("an expired history can be deleted from its row", async () => {
  // no TMDB key, so the page cannot rebuild it by itself
  const p = await open({ settings: { ...SETTINGS, tmdbKey: "" }, "history:old": { name: "Old", rows: [], ratings: [] } });
  assert.match(p.text("profiles"), /Old.*Picks expired/);
  await p.click(button(p, "Old", "Delete"));
  await p.settle();
  assert.equal((await p.storage.get("history:old"))["history:old"], undefined);
});

test("data: refresh the catalogue, clear the cache, wipe everything", async () => {
  const p = await open({ settings: SETTINGS, "c:omdb:tt1": { v: {}, exp: 0 }, "c:ids:tv:1": { v: null, exp: 0 } });
  await p.click(p.$("refresh-catalogue"));
  await p.settle(200);
  assert.equal((await p.storage.get("catalogue")).catalogue.items.length, F.COUNT);
  await p.click(p.$("clear-cache"));
  await p.settle();
  assert.match(p.text("data-status"), /^Cleared 5 cached entries\.$/, "two cached lookups, the two lists of services and the catalogue");
  assert.equal((await p.storage.get("settings")).settings.tmdbKey, SETTINGS.tmdbKey, "keys are kept");

  p.dialogs.confirm = false;
  await p.click(p.$("wipe"));
  assert.ok((await p.storage.get("settings")).settings, "cancel keeps everything");
  p.dialogs.confirm = true;
  await p.click(p.$("wipe"));
  assert.deepEqual(await p.storage.get(null), {});

  const noKey = await open({});
  await noKey.click(noKey.$("refresh-catalogue"));
  assert.equal(noKey.text("data-status"), "Add your TMDB key first.");
});

test("only one task runs at a time", async () => {
  const p = await open({ settings: SETTINGS }, { slow: true });
  p.$("refresh-catalogue").dispatchEvent(new p.window.MouseEvent("click", { bubbles: true }));
  let sawLocked = false;
  for (let i = 0; i < 200 && !sawLocked; i++) {
    await new Promise((r) => setTimeout(r, 1));
    sawLocked = !p.$("build").hidden && [...p.document.querySelectorAll("button")].every((b) => b.disabled);
  }
  assert.ok(sawLocked, "buttons are off while a task runs");
  for (let i = 0; i < 400 && !p.$("build-status").className; i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok([...p.document.querySelectorAll("button")].every((b) => !b.disabled), "and back on after");
});
