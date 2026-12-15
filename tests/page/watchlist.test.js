// The Year filter's own controls, and My list: the heart on every title, the list view,
// and the save button in the details.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");
const O = require("./oracle.js");

const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };
const VIEW = { sort: "popular", service: "", mood: "", genre: "", lang: "", kind: "", minRating: 0, hideWatched: true };

async function open(extra) {
  const p = await H.open("app.html", { storage: { settings: SETTINGS, catalogue: F.storedCatalogue(0), ...(extra || {}) }, routes: F.routes() });
  assert.deepEqual(p.errors, []);
  return p;
}
const heart = (p, key) => p.$("list").querySelector('.heart[data-key="' + key + '"]');
const saved = async (p) => Object.keys((await p.storage.get("watchlist")).watchlist || {});

test("Year lists this year, the last 5 years, each decade with titles, and Pick years", async () => {
  const p = await open();
  const now = new Date().getFullYear();
  const decades = [...new Set(F.titlesOn([F.NETFLIX]).map((t) => Number(t.year)).filter(Boolean).map((y) => y - (y % 10)))].sort((a, b) => b - a);
  assert.deepEqual(p.options("years"), ["", "recent:1", "recent:5", ...decades.map((d) => "decade:" + d), "custom"]);
  assert.equal(p.optionLabels("years")[1], "This year (" + now + ")");
  assert.equal(p.optionLabels("years")[3], decades[0] + "s");
  assert.equal(p.$("year-range").hidden, true, "the From and To boxes show only for Pick years");
  await p.choose("sort", "popular");
  await p.choose("years", "decade:2000");
  assert.equal(p.$("clearFilters").hidden, false, "a year choice counts as a filter");
  assert.deepEqual(p.keys(), O.expected({ ...VIEW, years: "decade:2000" }, null, false).slice(0, 60));
  // the IMDb sort: only decade titles whose rating has been checked, and it checks some on its own
  await p.choose("sort", "rating");
  await p.settle(80);
  const rated = O.expected({ ...VIEW, sort: "rating", years: "decade:2000" }, null, O.loadedKeys(p.storage.data));
  assert.ok(rated.length > 0);
  assert.deepEqual(p.keys(), rated.slice(0, 60));
  await p.choose("sort", "popular");
  await p.choose("years", "custom");
  assert.equal(p.$("year-range").hidden, false);
  assert.equal(p.document.activeElement, p.$("yearFrom"), "focus moves to From");
  assert.equal(p.$("clearFilters").hidden, true, "Pick years with both boxes empty filters nothing");
  const y = F.titlesOn([F.NETFLIX]).map((t) => t.year).filter(Boolean).sort()[10];
  await p.choose("yearFrom", y);
  await p.choose("yearTo", y);
  const one = O.expected({ ...VIEW, years: "custom", yearFrom: y, yearTo: y }, null, false);
  assert.ok(one.length > 0);
  assert.deepEqual(p.keys(), one.slice(0, 60), "one year");
  assert.ok(p.cards().every((c) => c.querySelector(".card-body .muted").textContent.startsWith(y)));
  await p.choose("yearFrom", "1890");
  assert.equal(p.$("yearFrom").value, "", "a year out of range is cleared");
  await p.choose("yearFrom", "2020");
  await p.choose("yearTo", "2005");
  assert.deepEqual(p.keys(), O.expected({ ...VIEW, years: "custom", yearFrom: "2005", yearTo: "2020" }, null, false).slice(0, 60), "a reversed range is read the right way round");
  await p.click(p.$("clearFilters"));
  assert.equal(p.$("years").value, "");
  assert.equal(p.$("year-range").hidden, true);
  assert.equal(p.$("yearFrom").value, "");
  assert.equal(p.text("summary"), F.titlesOn([F.NETFLIX]).length + " titles on Netflix (AE)");
});

test("the heart saves a title, My list shows saved titles, and taking one off removes it", async () => {
  const p = await open();
  await p.choose("sort", "popular");
  const [a, b, c] = p.keys();
  const h = heart(p, a);
  assert.equal(h.getAttribute("aria-pressed"), "false");
  assert.match(h.getAttribute("aria-label"), /^Save .+ to My list$/);
  assert.ok(!p.card(a).contains(h), "the heart is its own button, not inside the card button");
  await p.click(h);
  assert.equal(heart(p, a).getAttribute("aria-pressed"), "true");
  assert.equal(heart(p, a).textContent, "♥");
  assert.equal(p.$("detail").hidden, true, "the heart does not open the details");
  await p.click(heart(p, b));
  await p.click(heart(p, c));
  assert.deepEqual((await saved(p)).sort(), [a, b, c].sort());
  assert.equal(p.$("myList").textContent, "♡ My list (3)");

  await p.click(p.$("myList"));
  assert.equal(p.$("myList").getAttribute("aria-pressed"), "true");
  assert.ok(p.options("sort").includes("saved"), "My list can sort by when a title was saved");
  assert.deepEqual(p.keys().sort(), [a, b, c].sort());
  assert.equal(p.text("summary"), "3 saved titles");
  await p.choose("sort", "saved");
  assert.deepEqual(p.keys(), [c, b, a], "newest saved first");

  // filters still apply inside My list
  const kindOfA = F.byKey.get(a).type === "tv" ? "series" : "movie";
  await p.choose("kind", kindOfA);
  const sameKind = [a, b, c].filter((k) => (F.byKey.get(k).type === "tv" ? "series" : "movie") === kindOfA);
  assert.deepEqual(p.keys().sort(), sameKind.sort());
  assert.equal(p.text("summary"), sameKind.length === 3 ? "3 saved titles" : sameKind.length + " of 3 saved titles");
  await p.choose("kind", "");

  await p.click(heart(p, b));
  assert.deepEqual(p.keys(), [c, a], "taken off the list, it leaves the view");
  assert.equal(p.document.activeElement, heart(p, a), "focus moves to the next heart");
  assert.equal(p.$("myList").textContent, "♥ My list (2)");

  await p.click(p.$("myList"));
  assert.equal(p.$("myList").getAttribute("aria-pressed"), "false");
  assert.ok(!p.options("sort").includes("saved"));
  assert.equal(p.$("sort").value, "popular", "back to the sort chosen before My list");
  assert.equal(p.text("summary"), F.titlesOn([F.NETFLIX]).length + " titles on Netflix (AE)");
});

test("My list keeps titles that left the catalogue, and the details have a save button", async () => {
  const gone = { "movie:424242": { t: "Gone Film", o: "Gone Film", y: "1999", g: ["Drama"], l: "fr", i: "/g.jpg", at: 5, u: Date.now() - 86400000 }, "bad key": { t: "x" } };
  const p = await open({ watchlist: gone });
  assert.equal(p.$("myList").textContent, "♡ My list (1)", "malformed entries are ignored");
  await p.click(p.$("myList"));
  assert.deepEqual(p.keys(), ["movie:424242"]);
  assert.deepEqual(p.pills("movie:424242"), ["Not on your services"]);
  await p.choose("years", "decade:1990");
  assert.deepEqual(p.keys(), ["movie:424242"]);
  await p.choose("years", "decade:2000");
  assert.deepEqual(p.keys(), []);
  assert.equal(p.$("list").querySelector(".empty").textContent, "None of your saved titles match these filters.");
  await p.choose("years", "");

  await p.click(p.$("myList"));
  const key = p.keys()[0];
  await p.click(p.card(key));
  await p.settle(40);
  const btn = p.$("detail").querySelector(".save-btn");
  assert.equal(btn.textContent, "♡ Save to My list");
  await p.click(btn);
  assert.equal(btn.textContent, "♥ Saved");
  assert.equal(heart(p, key).getAttribute("aria-pressed"), "true", "the card's heart follows");
  assert.deepEqual((await saved(p)).sort(), ["movie:424242", key].sort());
});

test("an empty My list says how to add titles; a search leaves My list", async () => {
  const p = await open();
  await p.click(p.$("myList"));
  assert.equal(p.text("summary"), "0 saved titles");
  assert.match(p.$("list").querySelector(".empty").textContent, /Tap the heart/);
  p.$("search").value = "title 1";
  await p.submit("search-form");
  assert.equal(p.$("myList").getAttribute("aria-pressed"), "false");
  assert.match(p.text("summary"), /results for/);
});

test("a title saved in another Couchwise tab shows here", async () => {
  const p = await open();
  const key = p.keys()[0];
  const t = F.byKey.get(key);
  await p.storageChanged({ watchlist: { newValue: { [key]: { t: t.name, y: t.year, at: 1 } } } });
  assert.equal(heart(p, key).getAttribute("aria-pressed"), "true");
  assert.equal(p.$("myList").textContent, "♡ My list (1)");
});

test("My list keeps TMDB details under six months old", async () => {
  const DAY = 86400000;
  const onService = F.titlesOn([F.NETFLIX])[0];
  const list = {
    [onService.key]: { t: "Old name", y: "1900", at: 1, u: 1 }, // on the services: takes the catalogue's details
    "movie:424242": { t: "Gone Film", y: "1999", at: 2, u: Date.now() - 200 * DAY }, // gone, too old, lookup fails: key only
    "movie:434343": { t: "Recent", y: "2001", at: 3, u: Date.now() - 10 * DAY } // gone but recent: kept as is
  };
  const p = await open({ watchlist: list });
  const { watchlist } = await p.storage.get("watchlist");
  assert.equal(watchlist[onService.key].t, onService.name);
  assert.equal(watchlist[onService.key].at, 1, "the save time is kept");
  assert.ok(watchlist[onService.key].u > 1);
  assert.deepEqual(watchlist["movie:424242"], { at: 2, u: 0 });
  assert.equal(watchlist["movie:434343"].t, "Recent");
  await p.click(p.$("myList"));
  assert.ok(p.cards().some((c) => c.querySelector(".card-title").textContent === "Saved title"), "a title with no details left still shows");
});

test("Chrome reporting our own save back (keys in A-Z order) does not redraw the list", async () => {
  const p = await open();
  const a = p.keys()[0];
  const h = heart(p, a);
  await p.click(h);
  h.focus();
  const before = p.$("list").firstElementChild;
  await p.storageChanged({ watchlist: { newValue: (await p.storage.get("watchlist")).watchlist } });
  assert.equal(p.$("list").firstElementChild, before, "the cards are the same nodes");
  assert.equal(p.document.activeElement, h, "keyboard focus stays on the heart");
});

test("Chrome reporting our own saves late does not undo a newer change", async () => {
  const p = await open();
  await p.choose("sort", "popular");
  const a = p.keys()[0];
  const copy = async () => JSON.parse(JSON.stringify((await p.storage.get("watchlist")).watchlist));
  await p.click(heart(p, a));
  const first = await copy();
  await p.click(heart(p, a));
  const second = await copy();
  const h = heart(p, a);
  h.focus();
  // Chrome reports every write, ours included; the first one can arrive after the second click
  await p.storageChanged({ watchlist: { newValue: first } });
  assert.equal(heart(p, a).getAttribute("aria-pressed"), "false", "the older write does not bring the title back");
  assert.equal(p.$("myList").textContent, "♡ My list");
  assert.equal(p.document.activeElement, h, "the list is not redrawn under the keyboard");
  await p.storageChanged({ watchlist: { newValue: second } });
  assert.equal(heart(p, a).getAttribute("aria-pressed"), "false");
  // a change from another tab still shows
  const t = F.byKey.get(a);
  await p.storageChanged({ watchlist: { newValue: { [a]: { t: t.name, at: 9 } } } });
  assert.equal(heart(p, a).getAttribute("aria-pressed"), "true");
});

test("the heart keeps one name and says saved through aria-pressed", async () => {
  const p = await open();
  const a = p.keys()[0];
  const name = heart(p, a).getAttribute("aria-label");
  await p.click(heart(p, a));
  assert.equal(heart(p, a).getAttribute("aria-pressed"), "true");
  assert.equal(heart(p, a).getAttribute("aria-label"), name);
});

test("Recently saved is My list's own sort: the full list's sort comes back and is the one remembered", async () => {
  const p = await open();
  await p.choose("sort", "popular");
  await p.click(heart(p, p.keys()[0]));
  await p.click(p.$("myList"));
  await p.choose("sort", "saved");
  assert.equal((await p.storage.get("appView")).appView.sort, "popular", "the next visit opens on the sort chosen for the full list");
  await p.storage.set({ catalogue: F.storedCatalogue(0) });
  await p.storageChanged({ catalogue: { newValue: F.storedCatalogue(0) } });
  assert.equal(p.$("sort").value, "saved", "a reload of the stored data keeps My list's sort");
  await p.click(p.$("myList"));
  assert.equal(p.$("sort").value, "popular", "leaving My list returns to the sort chosen before");
  assert.ok(!p.options("sort").includes("saved"));
});

test("taking a title off My list from its details returns focus to the My list button", async () => {
  const p = await open();
  const a = p.keys()[0];
  await p.click(heart(p, a));
  await p.click(p.$("myList"));
  p.card(a).focus();
  await p.click(p.card(a));
  await p.settle(40);
  await p.click(p.$("detail").querySelector(".save-btn"));
  assert.deepEqual(p.keys(), []);
  await p.key("Escape");
  assert.equal(p.$("detail").hidden, true);
  assert.equal(p.document.activeElement, p.$("myList"));
});

test("a Year decade the stored catalogue no longer has is cleared, not kept hidden", async () => {
  const p = await open();
  await p.choose("years", "decade:1990");
  const cat = F.storedCatalogue(0);
  cat.items = cat.items.filter((x) => !/^199/.test(x.y));
  await p.storage.set({ catalogue: cat });
  await p.storageChanged({ catalogue: { newValue: cat } });
  assert.ok(!p.options("years").includes("decade:1990"));
  assert.equal(p.$("years").value, "");
  assert.ok(p.keys().length > 0, "no hidden year filter left on");
  assert.equal(p.$("clearFilters").hidden, true);
});

test("a saved title refreshed from TMDB keeps its genres; one taken off meanwhile stays off", async () => {
  const DAY = 86400000;
  const [gone, other] = F.titlesOn([F.DISNEY]).filter((t) => !t.services.includes(F.NETFLIX));
  const wl = { [gone.key]: { t: "Old", y: gone.year, at: 1, u: Date.now() - 130 * DAY }, [other.key]: { t: "Other", y: other.year, at: 2, u: Date.now() - 130 * DAY } };
  let release;
  const gate = new Promise((r) => (release = r));
  const base = F.routes();
  const routes = async (u) => (u.pathname.endsWith("/" + other.key.replace(":", "/")) ? (await gate, base(u)) : base(u));
  const p = await H.open("app.html", { storage: { settings: SETTINGS, catalogue: F.storedCatalogue(0), watchlist: wl }, routes });
  assert.deepEqual(p.errors, []);
  await p.click(p.$("myList"));
  // the first title was refreshed; TMDB has not answered for the second yet: take it off now
  await p.click(heart(p, other.key));
  release();
  await p.settle(40);
  const { watchlist } = await p.storage.get("watchlist");
  assert.deepEqual(Object.keys(watchlist), [gone.key], "the refresh does not put it back");
  assert.equal(watchlist[gone.key].t, gone.name);
  assert.deepEqual([...watchlist[gone.key].g], gone.genres, "genres come back with the refresh, so the Genre filter still finds it");
});

test("Surprise me inside My list picks from the saved titles on your services only", async () => {
  const gone = { "movie:424242": { t: "Gone Film", y: "1999", g: ["Drama"], l: "fr", at: 5, u: Date.now() } };
  const p = await open({ watchlist: gone });
  await p.click(p.$("myList"));
  await p.click(p.$("surprise"));
  assert.equal(p.$("detail").hidden, true);
  assert.match(p.text("notice"), /^Nothing in My list to suggest/);
  await p.click(p.$("myList"));
  const a = p.keys()[3];
  await p.click(heart(p, a));
  await p.click(p.$("myList"));
  for (let i = 0; i < 3; i++) {
    await p.click(p.$("surprise"));
    await p.settle(40);
    assert.equal(p.$("detail").hidden, false);
    assert.equal(p.$("detail").querySelector("h2").textContent, F.byKey.get(a).name, "only the saved title on your services");
    await p.key("Escape");
  }
});

test("My list from a search clears the search; Clear filters keeps My list", async () => {
  const p = await open();
  const a = p.keys()[0];
  await p.click(heart(p, a));
  p.$("search").value = "title 1";
  await p.submit("search-form");
  assert.match(p.text("summary"), /results for/);
  await p.click(p.$("myList"));
  assert.equal(p.$("search").value, "");
  assert.deepEqual(p.keys(), [a]);
  await p.choose("kind", F.byKey.get(a).type === "tv" ? "movie" : "series");
  assert.deepEqual(p.keys(), []);
  await p.click(p.$("clearFilters"));
  assert.equal(p.$("myList").getAttribute("aria-pressed"), "true");
  assert.deepEqual(p.keys(), [a]);
});
