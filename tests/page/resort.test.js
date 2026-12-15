// "New scores loaded. Re-sort" and "Clear filters" next to the things that can upset them:
// search, profile switches, Show more, the details panel setting a score, focus and the
// saved view.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");
const O = require("./oracle.js");

const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };
const ready = (extra) => ({ settings: SETTINGS, catalogue: F.storedCatalogue(), ...(extra || {}) });
const open = (storage, routeOpts) => H.open("app.html", { storage, routes: F.routes(routeOpts) });
const ALL = { mood: "", genre: "", lang: "", kind: "", minRating: 0, hideWatched: true, ratingsWeight: 25 };

/** A second visit: every title's scores were looked up on the first one. */
async function secondVisit(extra) {
  const first = await open(ready(extra));
  await first.choose("hideWatched", false);
  await first.choose("sort", "popular");
  await first.scrollAll();
  await first.click(first.$("more"));
  await first.scrollAll();
  const log = [];
  const p = await H.open("app.html", { storage: first.storage.data, routes: F.routes({ log }) });
  return { p, log };
}

test("Re-sort: not offered when the details panel only repeats a score already known", async () => {
  const { p } = await secondVisit();
  await p.choose("sort", "rating");
  assert.equal(p.$("resort").hidden, true);
  await p.click(p.card(p.keys()[0]));
  await p.settle(120);
  assert.match(p.$("detail").querySelector(".scores").textContent, /IMDb/);
  assert.equal(p.$("resort").hidden, true, "nothing new arrived, so nothing to re-sort");
  assert.deepEqual(p.errors, []);
});

test("Re-sort: a score set by the details panel is offered, and Re-sort then hides it", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  assert.equal(p.$("sort").value, "match");
  const last = p.keys()[59];
  await p.click(p.card(last));
  await p.settle(120);
  await p.key("Escape");
  assert.equal(p.$("resort").hidden, false);
  await p.click(p.$("resort"));
  assert.equal(p.$("resort").hidden, true);
  assert.deepEqual(p.errors, []);
});

test("Re-sort: hidden while search results are open, and back once the search is cleared", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  await p.scrollAll();
  assert.equal(p.$("resort").hidden, false);
  p.$("search").value = "Title 1";
  await p.submit("search-form");
  assert.match(p.text("summary"), /results for/);
  assert.equal(p.$("resort").hidden, true, "search results keep TMDB's order: nothing to re-sort");
  p.$("search").value = "";
  await p.submit("search-form");
  assert.equal(p.$("resort").hidden, false, "still offered after the search");
  assert.deepEqual(p.errors, []);
});

test("Re-sort: scores loaded while searching count once the search is cleared", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  assert.equal(p.$("resort").hidden, true);
  p.$("search").value = "Title";
  await p.submit("search-form");
  await p.scrollAll(); // scores load for catalogue titles that the browse list has already placed
  p.$("search").value = "";
  await p.submit("search-form");
  assert.equal(p.$("resort").hidden, false, "the browse list was placed before these scores arrived");
  assert.deepEqual(p.errors, []);
});

test("Re-sort: a profile switch sorts afresh, so the button goes", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  assert.equal(p.$("sort").value, "match");
  await p.scrollAll();
  assert.equal(p.$("resort").hidden, false);
  const other = [...p.$("profiles").querySelectorAll("button")].find((b) => !b.classList.contains("on"));
  await p.click(other);
  assert.equal(p.$("resort").hidden, true);
  assert.deepEqual(p.errors, []);
});

test("Re-sort: kept through Clear filters and Show more, which never move cards", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  await p.choose("kind", "series");
  await p.scrollAll();
  assert.equal(p.$("resort").hidden, false);
  const before = p.keys();
  await p.click(p.$("more"));
  const kept = before.filter((k) => p.keys().includes(k));
  assert.deepEqual(p.keys().slice(0, kept.length), kept, "Show more never reorders");
  assert.equal(p.$("resort").hidden, false, "still offered after Show more");
  await p.scrollAll();
  await p.click(p.$("clearFilters"));
  assert.equal(p.$("resort").hidden, false, "still offered after Clear filters");
  await p.click(p.$("more"));
  await p.scrollAll();
  await p.click(p.$("resort"));
  const on = [...p.$("profiles").querySelectorAll("button")].find((b) => b.classList.contains("on")).textContent;
  const prof = Object.values(F.PROFILES).find((x) => x.name === on);
  const want = O.expected({ ...ALL, sort: "match" }, prof, true);
  assert.deepEqual(p.keys(), want.slice(0, p.keys().length), "every score loaded is used");
  assert.equal(p.$("resort").hidden, true);
  assert.deepEqual(p.errors, []);
});

test("Re-sort: focus does not stay on the hidden button, and the saved view is unchanged", async () => {
  const p = await open(ready());
  await p.scrollAll();
  const saved = (await p.storage.get("appView")).appView;
  p.$("resort").focus();
  await p.click(p.$("resort"));
  assert.notEqual(p.document.activeElement, p.$("resort"), "keyboard focus moves somewhere visible");
  assert.notEqual(p.document.activeElement, p.document.body);
  assert.deepEqual((await p.storage.get("appView")).appView, saved);
  assert.deepEqual(p.errors, []);
});

test("Clear filters with search results open: filters go, the results stay", async () => {
  const p = await open(ready());
  p.$("search").value = "Title 1";
  await p.submit("search-form");
  const all = p.keys();
  assert.ok(all.length > 1);
  await p.choose("kind", "movie");
  await p.choose("minRating", "8");
  assert.ok(p.keys().length < all.length);
  assert.equal(p.$("clearFilters").hidden, false);
  await p.click(p.$("clearFilters"));
  assert.deepEqual(p.keys(), all, "the same results in the same order");
  assert.match(p.text("summary"), /results for “Title 1”/);
  assert.equal(p.$("search").value, "Title 1", "the search is kept");
  assert.equal(p.document.activeElement, p.$("sort"), "focus goes to Sort");
  assert.deepEqual(p.errors, []);
});

test("Clear filters: the saved view keeps sort, profile, Hide watched and slider, and filters are not saved", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  await p.choose("sort", "rt");
  await p.choose("ratingsWeight", 40);
  await p.choose("mood", "Emotional");
  await p.click(p.$("clearFilters"));
  const { appView } = await p.storage.get("appView");
  assert.equal(appView.sort, "rt");
  assert.equal(appView.ratingsWeight, 40);
  assert.equal(appView.hideWatched, true);
  assert.ok(!("mood" in appView));
  const again = await H.open("app.html", { storage: p.storage.data, routes: F.routes() });
  assert.equal(again.$("sort").value, "rt");
  assert.equal(again.$("mood").value, "");
  assert.equal(again.$("clearFilters").hidden, true);
  assert.deepEqual(again.errors, []);
});
