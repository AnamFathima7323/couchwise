// Streaming services: the picker on the settings page, downloading only what changed,
// the Service filter, service names on cards, watch links, and catalogues saved before
// services existed. The every-combination sweep with two services is in filters.test.js.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");

const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };
const BOTH = [F.NETFLIX, F.DISNEY];
const NETFLIX_ONLY = F.TITLES[1]; // a show on Netflix only
const ON_BOTH = F.TITLES[3]; // a show on Netflix and Disney Plus
const DISNEY_ONLY = F.ALL[F.COUNT]; // a film on Disney Plus only

const page = (name, storage, routeOpts) => H.open(name, { storage, routes: F.routes(routeOpts) });

/** Discover calls that read titles (not mood searches), as their provider parameter. */
const titleReads = (log) =>
  log
    .map((h) => new URL(h))
    .filter((u) => u.pathname.startsWith("/3/discover/") && u.searchParams.get("sort_by") && !u.searchParams.get("with_keywords") && !u.searchParams.get("with_genres"))
    .map((u) => u.searchParams.get("with_watch_providers"));

const serviceBoxes = (p) => [...p.$("services").querySelectorAll("label")].map((l) => ({ name: l.childNodes[1].textContent, note: (l.querySelector("span") || {}).textContent || "", id: Number(l.querySelector("input").value), on: l.querySelector("input").checked, hidden: l.hidden }));

function tick(p, id, on) {
  const box = p.$("services").querySelector(`input[value="${id}"]`);
  box.checked = on;
  box.dispatchEvent(new p.window.Event("change", { bubbles: true }));
}

// ---------- the Couchwise page ----------

test("Netflix only: no Service filter, no service names on cards, the summary says Netflix", async () => {
  const p = await page("app.html", { settings: SETTINGS, catalogue: F.storedCatalogue() });
  assert.equal(p.$("service-wrap").hidden, true);
  assert.equal(p.text("summary"), F.COUNT + " titles on Netflix (" + F.REGION + ")");
  await p.choose("sort", "popular");
  assert.ok(!p.pills(ON_BOTH.key).some((x) => /Disney/.test(x)), "no service names with one service");
  assert.deepEqual(p.errors, []);
});

test("two services: the Service filter, service names on cards, the count and Clear filters", async () => {
  const p = await page("app.html", { settings: { ...SETTINGS, services: BOTH }, catalogue: F.storedCatalogue(0, BOTH) });
  const all = F.titlesOn(BOTH).length;
  assert.equal(p.$("service-wrap").hidden, false);
  assert.deepEqual(p.optionLabels("service"), ["Any service", "Netflix", "Disney Plus"]);
  assert.equal(p.text("summary"), all + " titles on Netflix and Disney Plus (" + F.REGION + ")");
  await p.choose("sort", "popular");
  await p.choose("hideWatched", false);
  await p.click(p.$("more"));
  assert.ok(p.pills(ON_BOTH.key).includes("Netflix · Disney Plus"));
  assert.ok(p.pills(NETFLIX_ONLY.key).includes("Netflix"));
  assert.ok(p.pills(DISNEY_ONLY.key).includes("Disney Plus"));

  await p.choose("service", String(F.DISNEY));
  const disney = F.titlesOn([F.DISNEY]);
  assert.match(p.text("summary"), new RegExp("^" + disney.length + " titles"));
  assert.ok(p.keys().includes(DISNEY_ONLY.key) && p.keys().includes(ON_BOTH.key) && !p.keys().includes(NETFLIX_ONLY.key));
  assert.equal(p.$("clearFilters").hidden, false, "a chosen service counts as a filter");
  await p.click(p.$("clearFilters"));
  assert.equal(p.$("service").value, "");
  assert.match(p.text("summary"), new RegExp("^" + all + " titles"));
  assert.deepEqual(p.errors, []);
});

test("more than two services: the summary counts them", async () => {
  const three = [F.NETFLIX, 9, F.DISNEY];
  const p = await page("app.html", { settings: { ...SETTINGS, services: three }, catalogue: F.storedCatalogue(0, three) });
  assert.equal(p.text("summary"), F.titlesOn(three).length + " titles on 3 services (" + F.REGION + ")");
  assert.deepEqual(p.optionLabels("service"), ["Any service", "Netflix", "Amazon Prime Video", "Disney Plus"]);
});

test("watch links: Netflix's search for Netflix titles, TMDB's where-to-watch page for the rest", async () => {
  const p = await page("app.html", { settings: { ...SETTINGS, services: BOTH }, catalogue: F.storedCatalogue(0, BOTH) });
  await p.choose("sort", "popular");
  await p.choose("hideWatched", false);
  await p.click(p.$("more"));
  const linksFor = async (t) => {
    await p.click(p.card(t.key));
    await p.settle(60);
    const out = [...p.$("detail").querySelectorAll(".actions a")].map((a) => [a.textContent, a.getAttribute("href"), a.className]);
    p.$("detail").querySelector(".x").click();
    return out;
  };
  const watch = (t) => "https://www.themoviedb.org/" + t.type + "/" + t.id + "/watch?locale=" + F.REGION;
  const netflix = (t) => "https://www.netflix.com/search?q=" + encodeURIComponent(t.name);

  assert.deepEqual((await linksFor(NETFLIX_ONLY)).slice(0, -1), [["Watch on Netflix", netflix(NETFLIX_ONLY), "btn"]]);
  assert.deepEqual((await linksFor(ON_BOTH)).slice(0, -1), [
    ["Watch on Netflix", netflix(ON_BOTH), "btn"],
    ["Where to watch", watch(ON_BOTH), "btn quiet"]
  ]);
  assert.deepEqual((await linksFor(DISNEY_ONLY)).slice(0, -1), [["Where to watch", watch(DISNEY_ONLY), "btn"]], "no Netflix button for a title not on Netflix");

  p.$("search").value = "outside";
  await p.submit("search-form");
  await p.click(p.card("movie:9001"));
  await p.settle(60);
  const outside = [...p.$("detail").querySelectorAll(".actions a")].map((a) => a.textContent);
  assert.deepEqual(outside, ["Where to watch", "TMDB page"], "a title on none of your services");
  assert.deepEqual(p.errors, []);
});

test("a catalogue saved before services existed opens as Netflix's, with no download", async () => {
  const log = [];
  const p = await page("app.html", { settings: SETTINGS, catalogue: F.oldCatalogue() }, { log });
  assert.equal(titleReads(log).length, 0, "nothing downloaded");
  assert.equal(p.text("summary"), F.COUNT + " titles on Netflix (" + F.REGION + ")");
  assert.deepEqual(p.errors, []);
});

test("a service ticked on the settings page downloads only that service on the open page", async () => {
  const log = [];
  const p = await page("app.html", { settings: { ...SETTINGS, services: BOTH }, catalogue: F.storedCatalogue() }, { log });
  assert.deepEqual([...new Set(titleReads(log))], [String(F.DISNEY)], "only Disney Plus was read");
  assert.equal(p.text("summary"), F.titlesOn(BOTH).length + " titles on Netflix and Disney Plus (" + F.REGION + ")");
  const { catalogue } = await p.storage.get("catalogue");
  assert.deepEqual(catalogue.services, BOTH);
  assert.deepEqual(p.errors, []);
});

// ---------- the settings page ----------

test("settings: TMDB's services for the country, Netflix ticked, the first 12 shown, Show all", async () => {
  const p = await page("options.html", { settings: SETTINGS });
  await p.settle(20);
  const boxes = serviceBoxes(p);
  assert.equal(boxes.length, F.SERVICES.length);
  assert.deepEqual(boxes.map((b) => b.name), F.SERVICES.map((s) => s.name), "in TMDB's order for the country");
  assert.deepEqual(boxes.filter((b) => b.on).map((b) => b.id), [F.NETFLIX]);
  assert.equal(boxes.filter((b) => !b.hidden).length, 12);
  assert.equal(p.$("services-more").hidden, false);
  assert.equal(p.$("services-more").textContent, "Show all " + F.SERVICES.length + " services");
  await p.click(p.$("services-more"));
  assert.ok(serviceBoxes(p).every((b) => !b.hidden));
  assert.equal(p.$("services-more").hidden, true);
  assert.deepEqual(p.errors, []);
});

test("settings: stores, free channels, plan copies and tiny services wait under Show all, with a reason", async () => {
  const p = await page("options.html", { settings: SETTINGS });
  await p.settle(20);
  const boxes = serviceBoxes(p);
  const notes = Object.fromEntries(boxes.filter((b) => b.note).map((b) => [b.name, b.note]));
  assert.deepEqual(notes, {
    "Apple TV Store": " (rent or buy)",
    "JustWatch TV Beta": " (free channel)",
    "Netflix Standard with Ads": " (same titles as the main plan)",
    "Tiny Films": " (few titles here)"
  });
  assert.ok(boxes.filter((b) => b.note).every((b) => b.hidden), "all of them under Show all");
  assert.deepEqual(boxes.slice(0, 3).map((b) => [b.name, b.hidden]), [["Netflix", false], ["Disney Plus", false], ["Amazon Prime Video", false]]);
  // counting asks TMDB once per kind for each service that is not hidden by its name or id
  const counted = new Set(p.fetch.calls.map((c) => c.url).filter((u) => u.pathname.startsWith("/3/discover/") && u.searchParams.get("page") === "1" && !u.searchParams.get("sort_by")).map((u) => u.searchParams.get("with_watch_providers")));
  assert.ok(!counted.has("2") && !counted.has("2791") && !counted.has("1796"), "stores, free channels and copies are not counted");
  assert.ok(counted.has("999") && counted.has(String(F.NETFLIX)));
  // the list is kept: a second visit asks nothing
  const q = await page("options.html", { settings: SETTINGS, ...(await p.storage.get(null)) });
  await q.settle(20);
  assert.ok(!q.fetch.calls.some((c) => c.url.pathname.startsWith("/3/watch/providers")));
  assert.deepEqual(p.errors, []);
});

test("settings: a ticked service past the first 12 stays in view", async () => {
  const last = F.SERVICES[F.SERVICES.length - 1].id;
  const p = await page("options.html", { settings: { ...SETTINGS, services: [F.NETFLIX, last] } });
  await p.settle(20);
  const b = serviceBoxes(p).find((x) => x.id === last);
  assert.equal(b.on, true);
  assert.equal(b.hidden, false);
});

test("settings: without a TMDB key the chosen services still show, with a hint", async () => {
  const p = await page("options.html", {});
  await p.settle(20);
  assert.deepEqual(serviceBoxes(p).map((b) => [b.name, b.on]), [["Netflix", true]]);
  assert.match(p.text("services-hint"), /Save your TMDB key/);
});

test("settings: ticking a service downloads only that service and rebuilds nothing else", async () => {
  const log = [];
  const p = await page("options.html", { settings: SETTINGS, catalogue: F.storedCatalogue() }, { log });
  await p.settle(20);
  tick(p, F.DISNEY, true);
  await p.submit("keys-form");
  await p.settle(200);
  const { settings, catalogue } = await p.storage.get(["settings", "catalogue"]);
  assert.deepEqual(settings.services, BOTH);
  assert.deepEqual(catalogue.services, BOTH);
  assert.equal(catalogue.items.length, F.titlesOn(BOTH).length);
  assert.deepEqual([...new Set(titleReads(log))], [String(F.DISNEY)], "Netflix was not read again");
  assert.match(p.text("usage"), new RegExp("Catalogue: " + F.titlesOn(BOTH).length + " titles on Netflix, Disney Plus in " + F.REGION));

  // untick Netflix: no download at all
  const before = log.length;
  tick(p, F.NETFLIX, false);
  await p.submit("keys-form");
  await p.settle(200);
  assert.equal(titleReads(log.slice(before)).length, 0);
  const after = (await p.storage.get("catalogue")).catalogue;
  assert.deepEqual(after.services, [F.DISNEY]);
  assert.equal(after.items.length, F.titlesOn([F.DISNEY]).length);
  assert.deepEqual(p.errors, []);
});

test("settings: at least one service must be ticked", async () => {
  const p = await page("options.html", { settings: SETTINGS, catalogue: F.storedCatalogue() });
  await p.settle(20);
  tick(p, F.NETFLIX, false);
  await p.submit("keys-form");
  await p.settle(20);
  assert.equal(p.text("keys-status"), "Tick at least one streaming service.");
  assert.equal((await p.storage.get("settings")).settings.services, undefined, "nothing saved");
});

test("settings: changing country keeps the ticks; a service the country lacks is dropped on save", async () => {
  const p = await page("options.html", { settings: { ...SETTINGS, services: [F.NETFLIX, 4242] }, catalogue: F.storedCatalogue() });
  await p.settle(20);
  assert.deepEqual(serviceBoxes(p).filter((b) => b.on).map((b) => b.id), [F.NETFLIX], "4242 is not offered here");
  tick(p, F.DISNEY, true);
  p.$("region").value = "GB";
  p.$("region").dispatchEvent(new p.window.Event("change"));
  await p.settle(20);
  assert.deepEqual(serviceBoxes(p).filter((b) => b.on).map((b) => b.id).sort((a, b) => a - b), BOTH, "ticks kept across a country change");
  p.$("region").value = F.REGION;
  p.$("region").dispatchEvent(new p.window.Event("change"));
  await p.settle(20);
  await p.submit("keys-form");
  await p.settle(200);
  assert.deepEqual((await p.storage.get("settings")).settings.services, BOTH);
  assert.deepEqual(p.errors, []);
});

// ---------- review, 10 Dec: services changing under an open page ----------

const O = require("./oracle.js");
const BROWSE = { sort: "popular", service: "", mood: "", genre: "", lang: "", kind: "", minRating: 0, hideWatched: true };

test("the summary names the chosen service alone when the Service filter is on", async () => {
  const p = await page("app.html", { settings: { ...SETTINGS, services: BOTH }, catalogue: F.storedCatalogue(0, BOTH) });
  await p.choose("service", String(F.DISNEY));
  assert.equal(p.text("summary"), F.titlesOn([F.DISNEY]).length + " titles on Disney Plus (" + F.REGION + ")");
  await p.choose("service", "");
  assert.equal(p.text("summary"), F.titlesOn(BOTH).length + " titles on Netflix and Disney Plus (" + F.REGION + ")");
});

test("a chosen service that is unticked in settings stops filtering, and does not come back", async () => {
  const p = await page("app.html", { settings: { ...SETTINGS, services: BOTH }, catalogue: F.storedCatalogue(0, BOTH) });
  await p.choose("service", String(F.DISNEY));
  assert.equal(p.$("clearFilters").hidden, false);
  // the settings page unticks Disney Plus and saves the smaller catalogue
  const one = { settings: { ...SETTINGS, services: [F.NETFLIX] }, catalogue: F.storedCatalogue(0, [F.NETFLIX]) };
  await p.storage.set(one);
  await p.storageChanged({ settings: { newValue: one.settings }, catalogue: { newValue: one.catalogue } });
  await p.settle(40);
  assert.equal(p.$("service-wrap").hidden, true);
  assert.equal(p.text("summary"), F.COUNT + " titles on Netflix (" + F.REGION + ")");
  assert.equal(p.$("clearFilters").hidden, true, "no filter is left on");
  // ticked again: the filter starts at Any service
  const two = { settings: { ...SETTINGS, services: BOTH }, catalogue: F.storedCatalogue(0, BOTH) };
  await p.storage.set(two);
  await p.storageChanged({ settings: { newValue: two.settings }, catalogue: { newValue: two.catalogue } });
  await p.settle(40);
  assert.equal(p.$("service").value, "");
  assert.equal(p.text("summary"), F.titlesOn(BOTH).length + " titles on Netflix and Disney Plus (" + F.REGION + ")");
  assert.deepEqual(p.errors, []);
});

test("after the page adds a service itself (same date), every sort places the new titles", async () => {
  const p = await page("app.html", { settings: { ...SETTINGS, services: BOTH }, catalogue: F.storedCatalogue() });
  for (const sort of ["popular", "newest", "rating", "popular"]) {
    await p.choose("sort", sort);
    await p.settle(80); // the IMDb sort checks scores for the most popular titles on its own
    assert.deepEqual(p.keys(), O.expected({ ...BROWSE, sort }, null, O.loadedKeys(p.storage.data), BOTH).slice(0, 60), sort);
  }
  assert.deepEqual(p.errors, []);
});

test("settings: a services change rebuilds the profiles even when an open page saved the catalogue first", async () => {
  const old = Date.now() - 86400000;
  const p = await page("options.html", {
    settings: SETTINGS,
    // an open Couchwise page has already downloaded Disney Plus for the new ticks
    catalogue: F.storedCatalogue(0, BOTH),
    profiles: { me: { ...F.PROFILES.me, builtAt: old } },
    "history:me": { name: "Me", rows: [{ title: "Title 1: Season 1: Episode 1", date: "2026-11-01" }], ratings: [] }
  });
  await p.settle(20);
  tick(p, F.DISNEY, true);
  await p.submit("keys-form");
  await p.settle(300);
  const { profiles, settings } = await p.storage.get(["profiles", "settings"]);
  assert.deepEqual(settings.services, BOTH);
  assert.ok(profiles.me.builtAt > old, "the profile was rebuilt with the new services");
  assert.deepEqual(p.errors, []);
});
