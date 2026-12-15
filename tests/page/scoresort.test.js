// The IMDb rating and Rotten Tomatoes sorts list only titles with that score. Titles not looked
// up yet wait until the page checks them: on its own when the list is short of a page (up to
// three batches of 40), or with "Check 40 more titles". Covers the button and its note, the
// minimum rating, the OMDb key missing, refused or at its limit, a new key, Surprise me, and a
// search or filter change while a batch is still running.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");
const O = require("./oracle.js");

const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };
const BASE = { sort: "rating", service: "", mood: "", genre: "", lang: "", kind: "", years: "", yearFrom: "", yearTo: "", minRating: 0, hideWatched: true };

/** flags.omdb: "ok", "down" (HTTP 500), "limit" or "badkey"; flags can change while the page is open. */
async function open({ settings, slow, extra } = {}) {
  const flags = { omdb: "ok" };
  const answers = {
    ok: F.routes({ slow }),
    down: F.routes({ slow, omdbDown: true }),
    limit: F.routes({ slow, omdbLimit: true }),
    badkey: F.routes({ slow, omdbBadKey: true })
  };
  const p = await H.open("app.html", {
    storage: { settings: settings || SETTINGS, catalogue: F.storedCatalogue(0), ...(extra || {}) },
    routes: (u) => (u.hostname === "www.omdbapi.com" ? answers[flags.omdb](u) : answers.ok(u))
  });
  assert.deepEqual(p.errors, [], "page loaded without errors");
  p.flags = flags;
  p.omdbCalls = () => p.fetch.calls.filter((c) => c.url.hostname === "www.omdbapi.com").length;
  return p;
}

const expectedNow = (p, view) => O.expected({ ...BASE, ...view }, null, O.loadedKeys(p.storage.data));
const imdbPill = (p, k) => p.pills(k).some((x) => /^IMDb \d/.test(x));

test("IMDb sort on a fresh page: only titles with an IMDb rating, checked on its own to fill the list", async () => {
  const p = await open();
  assert.equal(p.$("sort").value, "popular");
  assert.equal(p.omdbCalls(), 0, "nothing looked up before a card scrolls into view");
  await p.choose("sort", "rating");
  await p.settle(400);
  const want = expectedNow(p, {});
  assert.deepEqual(p.keys(), want.slice(0, 60));
  assert.equal(want.length, F.TITLES.filter((t) => t.imdbID && t.imdb != null).length, "every title with an IMDb rating, all 70 titles checked in two batches");
  for (const k of p.keys()) assert.ok(imdbPill(p, k), k + " shows an IMDb rating");
  assert.ok(p.omdbCalls() <= 70, "one OMDb request at most per title: " + p.omdbCalls());
  assert.equal(p.$("checkMore").hidden, true, "nothing left to check");
  assert.equal(p.$("checkNote").hidden, false);
  assert.equal(p.text("checkNote"), "Every title here has been checked for an IMDb rating.");

  await p.choose("sort", "rt");
  await p.settle(40);
  const rt = expectedNow(p, { sort: "rt" });
  assert.deepEqual(p.keys(), rt.slice(0, 60));
  for (const k of p.keys()) assert.ok(p.pills(k).some((x) => /^RT \d+%$/.test(x)), k + " shows an RT score");
  assert.equal(p.text("checkNote"), "Every title here has been checked for a Rotten Tomatoes score.");

  await p.choose("sort", "popular");
  assert.equal(p.$("checkNote").hidden, true, "no note on the other sorts");
  assert.equal(p.$("checkMore").hidden, true);
  assert.deepEqual(p.errors, []);
});

test("minimum rating on the IMDb sort: a title under it on TMDB but over it on IMDb is still found", async () => {
  // TMDB rating under 7 (the page's only rating before a lookup), IMDb rating 7 or more
  const hidden = F.TITLES.filter((t) => t.imdbID && t.imdb != null && t.imdb >= 7 && t.votes >= 20 && t.vote < 7);
  assert.ok(hidden.length > 3, "the fixture has such titles");
  const p = await open();
  await p.choose("minRating", 7);
  await p.choose("sort", "rating");
  await p.settle(400);
  const want = expectedNow(p, { minRating: 7 });
  assert.deepEqual(p.keys(), want.slice(0, 60));
  for (const t of hidden) assert.ok(p.keys().includes(t.key), t.key + " (TMDB " + t.vote + ", IMDb " + t.imdb + ") is listed");
  for (const k of p.keys()) {
    const m = p.pills(k).map((x) => /^IMDb (\S+)/.exec(x)).find(Boolean);
    assert.ok(m && Number(m[1]) >= 7, k + " is at the minimum or over");
  }
  assert.deepEqual(p.errors, []);
});

test("Check more titles: shown when the page stops checking on its own, checks the 40 most popular, keeps focus", async () => {
  const p = await open();
  p.flags.omdb = "down"; // every lookup fails, so nothing gets checked in the three automatic batches
  await p.choose("sort", "rating");
  await p.settle(600);
  assert.deepEqual(p.keys(), []);
  const b = p.$("checkMore");
  assert.equal(b.hidden, false);
  assert.equal(b.disabled, false);
  assert.equal(b.textContent, "Check 40 more titles");
  // titles with no IMDb id are settled by TMDB alone, with no OMDb lookup
  const before = O.loadedKeys(p.storage.data);
  const unchecked = F.TITLES.filter((t) => !before.has(t.key));
  assert.ok(unchecked.length > 60);
  assert.equal(p.text("checkNote"), unchecked.length + " more titles have not been checked for an IMDb rating yet.");
  const afterAuto = p.omdbCalls();
  // one batch of 40, three tries each; a batch where every lookup failed is not repeated on its own
  assert.ok(afterAuto <= 40 * 3, "OMDb requests while it is down: " + afterAuto);
  await p.settle(100);
  assert.equal(p.omdbCalls(), afterAuto, "it stops checking on its own");

  p.flags.omdb = "ok";
  b.focus();
  await p.click(b);
  await p.settle(400);
  const byPopularity = unchecked.slice().sort((x, y) => y.popularity - x.popularity || (x.key < y.key ? -1 : 1));
  const checked = [...O.loadedKeys(p.storage.data)].filter((k) => !before.has(k));
  assert.deepEqual(checked.sort(), byPopularity.slice(0, 40).map((t) => t.key).sort(), "the 40 most popular titles");
  assert.deepEqual(p.keys(), expectedNow(p, {}).slice(0, 60));
  assert.ok(p.keys().length > 20);
  assert.equal(b.hidden, false, "some still to check");
  assert.equal(b.textContent, "Check " + (unchecked.length - 40) + " more titles");
  assert.equal(p.document.activeElement, b, "focus stays on the button");

  await p.click(b);
  await p.settle(400);
  assert.equal(b.hidden, true, "all checked");
  assert.equal(p.document.activeElement, p.$("sort"), "the button went away: focus moves to Sort");
  assert.deepEqual(p.keys(), expectedNow(p, {}).slice(0, 60));
  assert.deepEqual(p.errors, []);
});

test("OMDb key at its daily limit: checking stops at once, the note says why, one notice", async () => {
  const p = await open();
  p.flags.omdb = "limit";
  await p.choose("sort", "rating");
  await p.settle(400);
  assert.ok(p.omdbCalls() <= 6, "stops after the requests already started: " + p.omdbCalls());
  assert.equal(p.$("checkMore").hidden, true);
  assert.match(p.text("checkNote"), /daily limit was reached; try again tomorrow\.$/);
  assert.match(p.text("notice"), /limit/i);
  const calls = p.omdbCalls();
  await p.choose("kind", "movie");
  await p.settle(100);
  assert.equal(p.omdbCalls(), calls, "a filter change does not start checking again");

  // a new key saved on the settings page: checking can start again
  p.flags.omdb = "ok";
  const settings = { ...SETTINGS, omdbKey: "efgh5678" };
  await p.storage.set({ settings });
  await p.storageChanged({ settings: { newValue: settings } });
  await p.settle(400);
  assert.ok(p.omdbCalls() > calls, "checking resumed with the new key");
  assert.ok(p.keys().length > 0);
  for (const k of p.keys()) assert.ok(imdbPill(p, k));
  assert.deepEqual(p.errors, []);
});

test("OMDb key refused: the note says to check the key, not that a limit was reached", async () => {
  const p = await open();
  p.flags.omdb = "badkey";
  await p.choose("sort", "rt");
  await p.settle(400);
  assert.ok(p.omdbCalls() <= 6);
  assert.equal(p.$("checkMore").hidden, true);
  assert.match(p.text("checkNote"), /The OMDb key was refused; check it in Settings\.$/);
  assert.ok(!/limit/.test(p.text("checkNote")));
  assert.deepEqual(p.errors, []);
});

test("no OMDb key: the score sorts say to add one and look nothing up", async () => {
  const p = await open({ settings: { tmdbKey: SETTINGS.tmdbKey, region: F.REGION } });
  await p.choose("sort", "rating");
  await p.settle(100);
  assert.deepEqual(p.keys(), []);
  assert.equal(p.omdbCalls(), 0);
  assert.equal(p.$("checkMore").hidden, true);
  assert.equal(p.text("checkNote"), "Add your OMDb key in Settings to sort by IMDb or Rotten Tomatoes.");
  assert.deepEqual(p.errors, []);
});

test("Surprise me on the IMDb sort picks from the whole filtered catalogue, not only titles checked", async () => {
  const p = await open();
  p.flags.omdb = "down";
  await p.choose("sort", "rating");
  await p.settle(600);
  assert.deepEqual(p.keys(), [], "nothing checked");
  p.window.Math.random = () => 0;
  await p.click(p.$("surprise"));
  await p.settle(60);
  assert.equal(p.$("detail").hidden, false, "a title was suggested");
  assert.ok(!/Nothing to suggest/.test(p.text("notice")));
  assert.deepEqual(p.errors, []);
});

test("a filter change while a batch is running: the list ends up right for the new filters", async () => {
  const p = await open({ slow: true });
  await p.choose("sort", "rating");
  await p.choose("kind", "series"); // the first batch is still running
  await p.settle(1500);
  const want = expectedNow(p, { kind: "series" });
  assert.deepEqual(p.keys(), want.slice(0, 60));
  assert.ok(p.keys().length > 10);
  for (const k of p.keys()) {
    assert.ok(k.startsWith("tv:"), k + " is a show");
    assert.ok(imdbPill(p, k));
  }
  assert.equal(p.$("checkMore").hidden, true);
  assert.deepEqual(p.errors, []);
});

test("a search while a batch is running keeps its results; clearing it returns to the IMDb list", async () => {
  const p = await open({ slow: true });
  await p.choose("sort", "rating");
  p.$("search").value = "Title 1";
  await p.submit("search-form");
  await p.settle(1500);
  assert.match(p.text("summary"), /results for “Title 1”/);
  assert.ok(p.keys().length > 0);
  assert.equal(p.$("checkMore").hidden, true, "no checking during a search");
  assert.equal(p.$("checkNote").hidden, true);
  p.$("search").value = "";
  await p.submit("search-form");
  await p.settle(1500);
  assert.deepEqual(p.keys(), expectedNow(p, {}).slice(0, 60));
  for (const k of p.keys()) assert.ok(imdbPill(p, k));
  assert.deepEqual(p.errors, []);
});

test("My list on the IMDb sort: saved titles with an IMDb rating, the unchecked ones checked", async () => {
  const p = await open();
  const noImdb = F.TITLES.find((t) => t.imdbID && t.imdb == null && t.i < 20);
  const withImdb = F.TITLES.filter((t) => t.imdbID && t.imdb != null && t.i < 20).slice(0, 2);
  for (const t of [noImdb, ...withImdb]) await p.click(p.$("list").querySelector('.heart[data-key="' + t.key + '"]'));
  await p.click(p.$("myList"));
  await p.choose("sort", "rating");
  await p.settle(400);
  const want = withImdb.slice().sort((a, b) => b.imdb - a.imdb || b.popularity - a.popularity).map((t) => t.key);
  assert.deepEqual(p.keys(), want);
  assert.equal(p.text("summary"), "2 of 3 saved titles");
  assert.equal(p.text("checkNote"), "Every title here has been checked for an IMDb rating.");
  assert.deepEqual(p.errors, []);
});
