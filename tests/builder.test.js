"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeStorage, fakeFetch, loadScripts } = require("./helpers.js");

const plain = (v) => JSON.parse(JSON.stringify(v));

// A tiny Netflix catalogue: two pages of shows, one page of films.
const DISCOVER = {
  tv: [
    [
      { id: 1, name: "Binged Show", original_language: "en", genre_ids: [18], first_air_date: "2020-01-01", vote_average: 8.1, vote_count: 500, popularity: 90, poster_path: "/abc123.jpg" },
      { id: 2, name: "Pick One", original_language: "ko", genre_ids: [18, 10749], first_air_date: "2024-01-01", vote_average: 7.9, vote_count: 300, popularity: 50, poster_path: "javascript:alert(1)" }
    ],
    [{ id: 3, name: "Pick Two", original_name: "Original Two", original_language: "en", genre_ids: [35], first_air_date: "2023-01-01", vote_average: 6.2, vote_count: 5, popularity: 20 }]
  ],
  movie: [[{ id: 10, title: "Film On Netflix", original_language: "en", genre_ids: [35], release_date: "2022-05-01", vote_average: 6.5, vote_count: 900, popularity: 70 }]]
};

function tmdbRoutes(u) {
  const p = u.pathname.replace(/^\/3/, "");
  if (p === "/genre/tv/list") return { genres: [{ id: 18, name: "Drama" }, { id: 35, name: "Comedy" }, { id: 10765, name: "Sci-Fi & Fantasy" }] };
  if (p === "/genre/movie/list") return { genres: [{ id: 18, name: "Drama" }, { id: 35, name: "Comedy" }, { id: 10749, name: "Romance" }] };
  const d = p.match(/^\/discover\/(tv|movie)$/);
  if (d) {
    assert.equal(u.searchParams.get("with_watch_providers"), "8");
    assert.equal(u.searchParams.get("watch_region"), "GB");
    // popularity order shifts between pages; the catalogue must page in a stable order
    assert.equal(u.searchParams.get("sort_by"), d[1] === "tv" ? "first_air_date.desc" : "primary_release_date.desc");
    const kw = u.searchParams.get("with_keywords") || "";
    const g = u.searchParams.get("with_genres") || "";
    if (kw || g) {
      // mood searches: "tearjerker" (156924) finds Pick One; Comedy (35) films find the one film
      const hits = [];
      if (d[1] === "tv" && kw.split("|").includes("156924")) hits.push({ id: 2 });
      if (d[1] === "movie" && g === "35") hits.push({ id: 10 });
      return { page: 1, total_pages: 1, results: hits };
    }
    const pages = DISCOVER[d[1]];
    const page = +u.searchParams.get("page");
    return { page, total_pages: pages.length, results: pages[page - 1] || [] };
  }
  if (p === "/search/multi") {
    const q = u.searchParams.get("query");
    if (q === "Old Film") return { results: [{ media_type: "person", id: 9 }, { media_type: "movie", id: 77, title: "Old Film", original_language: "fr", genre_ids: [18] }] };
    return { results: [] };
  }
  if (p === "/movie/77/keywords") return { keywords: [{ id: 9672, name: "based on true story" }] };
  const r = p.match(/^\/(tv|movie)\/(\d+)\/recommendations$/);
  if (r) {
    const lists = { "tv:1": [{ media_type: "tv", id: 2 }, { media_type: "tv", id: 3 }, { media_type: "tv", id: 500 }], "movie:77": [{ media_type: "tv", id: 3 }, { media_type: "movie", id: 10 }] };
    return { page: 1, total_pages: 1, results: lists[r[1] + ":" + r[2]] || [] };
  }
  return { status: 404, body: {} };
}

function setup(initial) {
  const storage = fakeStorage(initial);
  const fetch = fakeFetch(tmdbRoutes);
  const ctx = loadScripts(["lib/core.js", "lib/api.js", "lib/builder.js"], { storage, fetch, language: "en-GB" });
  return { B: ctx.RLBuilder, storage, fetch, settings: { tmdbKey: "k", region: "GB" } };
}

const history = {
  name: "Someone",
  rows: [
    ...Array.from({ length: 12 }, (_, i) => ({ title: `Binged Show: Season 1: "Episode ${i + 1}"`, date: "2026-11-0" + ((i % 9) + 1) })),
    { title: "Old Film", date: "2021-03-04" },
    { title: "Unknown Thing", date: "2021-03-04" }
  ],
  ratings: [{ title: "Old Film", rating: 2, date: "2021-03-05" }, { title: "Never Watched But Rated", rating: -1, date: "" }]
};

test("catalogue reads every page and caches for three days", async () => {
  const { B, storage, fetch, settings } = setup();
  const progress = [];
  const cat = await B.getCatalogue(settings, (t) => progress.push(t));
  assert.equal(cat.region, "GB");
  assert.deepEqual(plain(cat.items.map((i) => i.k).sort()), ["movie:10", "tv:1", "tv:2", "tv:3"]);
  const two = cat.items.find((i) => i.k === "tv:2");
  assert.deepEqual(plain(two), { k: "tv:2", t: "Pick One", o: "", y: "2024", l: "ko", g: ["Drama", "Romance"], v: 7.9, c: 300, p: 50, i: "", m: [3], s: [8] });
  assert.deepEqual(plain(cat.services), [8], "Netflix when no service is chosen");
  assert.equal(cat.names[8], "Netflix");
  assert.ok(progress.some((t) => /page 2 of 2/.test(t)));
  const calls = fetch.calls.length;
  await B.getCatalogue(settings);
  assert.equal(fetch.calls.length, calls, "served from storage");
  await B.getCatalogue({ ...settings, region: "GB" }, null, true);
  assert.ok(fetch.calls.length > calls, "force refreshes");
  assert.equal(storage.data.catalogue.items.length, 4);
});

test("buildProfile matches titles, builds taste and picks, and saves", async () => {
  const { B, storage, settings } = setup();
  const p = plain(await B.buildProfile(history, settings, () => {}));
  assert.equal(p.id, "someone");
  assert.equal(p.name, "Someone");
  assert.equal(p.region, "GB");
  assert.deepEqual(p.stats, { rows: 14, titles: 4, matched: 2, rated: 2 });
  assert.deepEqual(p.unmatched.sort(), ["Never Watched But Rated", "Unknown Thing"]);
  // tv:3 is recommended by both favourites so it leads; watched titles never appear; tv:500 is not on Netflix
  assert.deepEqual(p.recs.map((r) => r.key), ["tv:3", "tv:2", "movie:10"]);
  assert.deepEqual(p.recs[0].because, ["Binged Show", "Old Film"]);
  assert.deepEqual(p.recs[1].because, ["Binged Show"]);
  assert.equal(p.watched["tv:1"], 12);
  assert.equal(p.watchedTitles["never watched but rated"], -1);
  assert.ok(p.taste.genres.Drama > 0);
  // the rated film is not on Netflix, so its mood comes from its own TMDB keywords
  assert.ok(p.taste.moods["Real stories"] > 0);
  assert.ok(storage.data.profiles.someone);
  assert.equal(storage.data["history:someone"].rows.length, 14);
});

test("profiles built at the same time are both kept; delete removes history too", async () => {
  const { B, storage, settings } = setup();
  await Promise.all([B.buildProfile({ ...history, name: "One" }, settings), B.buildProfile({ ...history, name: "Two" }, settings)]);
  assert.deepEqual(Object.keys(storage.data.profiles).sort(), ["one", "two"]);
  await B.deleteProfile("one");
  assert.deepEqual(Object.keys(storage.data.profiles), ["two"]);
  assert.ok(!("history:one" in storage.data));
});

test("profiles expire before TMDB's six-month limit; the history stays for a rebuild", async () => {
  const { B, storage, settings } = setup();
  await B.buildProfile({ ...history, name: "Old" }, settings);
  await B.buildProfile({ ...history, name: "New" }, settings);
  const now = Date.now();
  storage.data.profiles.old.builtAt = now - 146 * 86400000;
  storage.data.profiles.new.builtAt = now - 110 * 86400000;
  assert.deepEqual(plain((await B.staleProfiles(now)).map((p) => p.id).sort()), ["new", "old"]);
  assert.deepEqual(plain(await B.expireProfiles(now)), ["old"]);
  assert.deepEqual(Object.keys(storage.data.profiles), ["new"]);
  assert.ok("history:old" in storage.data, "the imported history is kept");
  assert.deepEqual(plain((await B.orphanHistories()).map((h) => h.id)), ["old"]);
  storage.data.profiles.new.builtAt = now;
  assert.deepEqual(plain(await B.staleProfiles(now)), []);
  // the oldest cached TMDB answer in a profile (30 days) plus the catalogue (3 days) stays under six months
  assert.ok(B.PROFILE_MAX_AGE + 33 * 86400000 < 180 * 86400000);
  // My list's details can come from a lookup cached 14 days: the limit leaves room for that
  assert.ok(B.WATCHLIST_MAX_AGE + 14 * 86400000 < 180 * 86400000);
  assert.ok(B.WATCHLIST_REFRESH < B.WATCHLIST_MAX_AGE);
});

test("catalogue items keep a safe poster path only", async () => {
  const { B, settings } = setup();
  const c = await B.refreshCatalogue(settings);
  const byKey = Object.fromEntries(c.items.map((i) => [i.k, i.i]));
  assert.equal(byKey["tv:1"], "/abc123.jpg");
  assert.equal(byKey["tv:2"], "");
});

test("a different name never overwrites a profile; the same name replaces it", async () => {
  const { B, storage, settings } = setup();
  await B.buildProfile({ ...history, name: "Anna" }, settings);
  await B.buildProfile({ ...history, name: "anna!" }, settings);
  assert.deepEqual(Object.keys(storage.data.profiles).sort(), ["anna", "anna-2"]);
  assert.equal(storage.data.profiles["anna-2"].name, "anna!");
  await B.buildProfile({ ...history, name: "Anna", rows: history.rows.slice(0, 3) }, settings);
  assert.deepEqual(Object.keys(storage.data.profiles).sort(), ["anna", "anna-2"]);
  assert.equal(storage.data["history:anna"].rows.length, 3);
});

test("buildProfile needs a name and stops on a rejected key", async () => {
  const { B, settings } = setup();
  await assert.rejects(B.buildProfile({ rows: [] }, settings), /name/);
  const storage = fakeStorage();
  const fetch = fakeFetch(() => ({ status: 401, body: {} }));
  const ctx = loadScripts(["lib/core.js", "lib/api.js", "lib/builder.js"], { storage, fetch });
  await assert.rejects(ctx.RLBuilder.buildProfile(history, settings), (e) => e.code === "auth");
  assert.equal(storage.data.profiles, undefined);
});

test("slug", () => {
  const { B } = setup();
  assert.equal(B.slug("Living Room TV"), "living-room-tv");
  assert.equal(B.slug("!!!"), "profile");
});

test("a rebuild keeps the profile's id, even one with a suffix", async () => {
  const { B, storage, settings } = setup();
  await B.buildProfile({ ...history, name: "Me" }, settings);
  await B.buildProfile({ ...history, name: "ME" }, settings);
  assert.deepEqual(Object.keys(storage.data.profiles).sort(), ["me", "me-2"]);
  await B.deleteProfile("me");
  await B.buildProfile({ ...storage.data["history:me-2"], profileId: "me-2" }, settings);
  assert.deepEqual(Object.keys(storage.data.profiles), ["me-2"]);
  assert.ok(!("history:me" in storage.data));
  assert.deepEqual(plain(await B.orphanHistories()), []);
  // an id that is not a slug is ignored
  await B.buildProfile({ ...history, name: "Other", profileId: "../x" }, settings);
  assert.ok("other" in storage.data.profiles);
});

test("two pages asking for the catalogue at once download it once", async () => {
  const { B, fetch, settings } = setup();
  await Promise.all([B.refreshCatalogue(settings), B.getCatalogue(settings)]);
  const discover = fetch.calls.filter((c) => c.url.pathname.startsWith("/3/discover/")).length;
  const { fetch: f2, B: B2, settings: s2 } = setup();
  await B2.refreshCatalogue(s2);
  assert.equal(discover, f2.calls.filter((c) => c.url.pathname.startsWith("/3/discover/")).length);
});

// ---------- several services ----------

const MULTI = {
  8: { tv: [{ id: 1, name: "Only Netflix" }, { id: 2, name: "On Both" }], movie: [] },
  337: { tv: [{ id: 2, name: "On Both" }], movie: [{ id: 20, title: "Only Disney" }] }
};

function multiRoutes(u) {
  const p = u.pathname.replace(/^\/3/, "");
  if (p === "/genre/tv/list" || p === "/genre/movie/list") return { genres: [] };
  if (p === "/watch/providers/tv")
    return { results: [{ provider_id: 337, provider_name: "Disney Plus", display_priorities: { GB: 3 }, logo_path: "/d.jpg" }, { provider_id: 8, provider_name: "Netflix", display_priorities: { GB: 1 }, logo_path: "/n.jpg" }, { provider_id: "bad", provider_name: "x" }] };
  if (p === "/watch/providers/movie")
    return { results: [{ provider_id: 9, provider_name: "Amazon Prime Video", display_priority: 2, logo_path: "javascript:1" }, { provider_id: 8, provider_name: "Netflix", display_priorities: { GB: 1 } }] };
  const d = p.match(/^\/discover\/(tv|movie)$/);
  if (d) {
    const ids = u.searchParams.get("with_watch_providers").split("|").map(Number);
    if (u.searchParams.get("with_keywords") || u.searchParams.get("with_genres")) {
      // every mood search finds the Disney film, so only new titles may take moods from it
      const hits = d[1] === "movie" && ids.includes(337) ? [{ id: 20 }] : d[1] === "tv" && ids.includes(8) ? [{ id: 1 }] : [];
      return { page: 1, total_pages: 1, results: hits };
    }
    assert.equal(ids.length, 1, "titles are read one service at a time, so each title knows its services");
    const results = ((MULTI[ids[0]] || {})[d[1]] || []).map((r) => ({ ...r, original_language: "en", genre_ids: [], vote_count: 50, vote_average: 7, popularity: 1 }));
    return { page: 1, total_pages: 1, results };
  }
  return { status: 404, body: {} };
}

function multiSetup(initial, fail) {
  const storage = fakeStorage(initial);
  // fail(url): true answers that request with HTTP 403, as a key or service problem would
  const fetch = fakeFetch((u) => (fail && fail(u) ? { status: 403, body: {} } : multiRoutes(u)));
  const ctx = loadScripts(["lib/core.js", "lib/api.js", "lib/builder.js"], { storage, fetch, language: "en-GB" });
  const settings = { tmdbKey: "t", omdbKey: "o", region: "GB", omdbDailyLimit: 950 };
  return { B: ctx.RLBuilder, storage, fetch, settings };
}

const discovered = (fetch, from) =>
  fetch.calls.slice(from || 0).filter((c) => c.url.pathname.startsWith("/3/discover/") && !c.url.searchParams.get("with_keywords") && !c.url.searchParams.get("with_genres")).map((c) => c.url.searchParams.get("with_watch_providers"));

test("services: TMDB's list for the region, in its order, kept a week", async () => {
  const { B, fetch, settings } = multiSetup();
  const list = plain(await B.serviceList(settings, "GB"));
  assert.deepEqual(list.map((x) => x.name), ["Netflix", "Amazon Prime Video", "Disney Plus"]);
  assert.equal(list[0].logo, "/n.jpg");
  assert.equal(list[1].logo, "", "an unsafe logo path is dropped");
  const calls = fetch.calls.length;
  await B.serviceList(settings, "GB");
  assert.equal(fetch.calls.length, calls, "cached");
  assert.deepEqual(plain(B.servicesOf({})), [8]);
  assert.deepEqual(plain(B.servicesOf({ services: [337, "8", 337, -1, "x"] })), [8, 337]);
  assert.deepEqual(plain(B.servicesOf({ services: [] })), [8], "never none");
});

test("services: titles know their services; ticking and unticking downloads only what changed", async () => {
  const { B, storage, fetch, settings } = multiSetup();
  const both = { ...settings, services: [337, 8] };
  const cat = plain(await B.getCatalogue(both));
  assert.deepEqual(cat.services, [8, 337]);
  assert.deepEqual(cat.names, { 8: "Netflix", 337: "Disney Plus" });
  const s = Object.fromEntries(cat.items.map((i) => [i.k, i.s]));
  assert.deepEqual(s, { "tv:1": [8], "tv:2": [8, 337], "movie:20": [337] });
  assert.ok(cat.items.every((i) => Array.isArray(i.m)), "every title has moods worked out");
  assert.deepEqual(discovered(fetch).sort(), ["337", "337", "8", "8"]);
  const moodCalls = fetch.calls.filter((c) => c.url.searchParams.get("with_keywords") || c.url.searchParams.get("with_genres"));
  assert.ok(moodCalls.length && moodCalls.every((c) => c.url.searchParams.get("with_watch_providers") === "8|337"), "one mood search covers both services");
  const at = cat.at;

  // untick Netflix: nothing downloads, its titles go, shared titles stay
  let from = fetch.calls.length;
  const disney = plain(await B.getCatalogue({ ...settings, services: [337] }));
  assert.equal(fetch.calls.length, from, "no download to drop a service");
  assert.deepEqual(disney.items.map((i) => [i.k, i.s]).sort(), [["movie:20", [337]], ["tv:2", [337]]]);
  assert.equal(disney.at, at, "the three-day refresh keeps its date");

  // tick Netflix again: only Netflix downloads; moods go to its new titles only
  from = fetch.calls.length;
  const again = plain(await B.getCatalogue(both));
  assert.deepEqual(discovered(fetch, from), ["8", "8"]);
  assert.ok(fetch.calls.slice(from).filter((c) => c.url.searchParams.get("with_keywords") || c.url.searchParams.get("with_genres")).every((c) => c.url.searchParams.get("with_watch_providers") === "8"));
  assert.deepEqual(Object.fromEntries(again.items.map((i) => [i.k, i.s])), s);
  const film = again.items.find((i) => i.k === "movie:20");
  assert.deepEqual(film.m, cat.items.find((i) => i.k === "movie:20").m, "a kept title keeps its moods");
  assert.deepEqual(plain(storage.data.catalogue.services), [8, 337]);

  // a new region downloads everything again
  from = fetch.calls.length;
  await B.getCatalogue({ ...both, region: "US" });
  assert.deepEqual(discovered(fetch, from).sort(), ["337", "337", "8", "8"]);
});

test("services: a catalogue saved before services existed is kept as Netflix's", async () => {
  const old = { v: 2, region: "GB", at: Date.now(), items: [{ k: "tv:1", t: "Old", o: "", y: "2020", l: "en", g: [], v: 7, c: 50, p: 1, i: "", m: [2] }] };
  const { B, storage, fetch, settings } = multiSetup({ catalogue: old });
  const cat = plain(await B.getCatalogue(settings));
  assert.equal(fetch.calls.length, 0, "no download");
  assert.equal(cat.v, 3);
  assert.deepEqual(cat.services, [8]);
  assert.deepEqual(cat.items[0].s, [8]);
  assert.deepEqual(cat.items[0].m, [2]);
  assert.equal(storage.data.catalogue.v, 3, "saved in the new format");
  assert.ok(B.isFresh(cat, "GB", [8]));
  assert.ok(!B.isFresh(cat, "GB", [8, 337]));
  assert.ok(B.isFresh(cat, "GB"), "services may be left out");
  assert.ok(!B.isFresh(old, "GB"));
});

// ---------- review, 10 Dec ----------

const titleRead = (u, id, type) => u.pathname === "/3/discover/" + type && u.searchParams.get("with_watch_providers") === String(id) && !u.searchParams.get("with_keywords") && !u.searchParams.get("with_genres");

test("services: a download that fails half way saves nothing, and the old catalogue stays", async () => {
  let failing = false;
  const { B, storage, settings } = multiSetup(undefined, (u) => failing && titleRead(u, 337, "movie"));
  const netflix = plain(await B.getCatalogue(settings));
  failing = true; // Disney Plus shows read fine, then its films fail
  await assert.rejects(B.getCatalogue({ ...settings, services: [8, 337] }), /HTTP 403/);
  assert.deepEqual(plain(storage.data.catalogue), netflix, "the Netflix catalogue is kept as it was, not saved half done");
  assert.ok(!B.isFresh(storage.data.catalogue, "GB", [8, 337]), "so the next visit tries again");

  // with nothing stored, a failure stores nothing
  const empty = multiSetup(undefined, (u) => titleRead(u, 337, "movie"));
  await assert.rejects(empty.B.getCatalogue({ ...empty.settings, services: [8, 337] }));
  assert.equal(empty.storage.data.catalogue, undefined);
});

test("services: a change when the catalogue is past three days downloads every service afresh", async () => {
  const { B, storage, fetch, settings } = multiSetup();
  await B.getCatalogue(settings);
  storage.data.catalogue.at = Date.now() - 4 * 86400000;
  const from = fetch.calls.length;
  const cat = plain(await B.getCatalogue({ ...settings, services: [8, 337] }));
  assert.deepEqual(discovered(fetch, from).sort(), ["337", "337", "8", "8"]);
  assert.ok(Date.now() - cat.at < 60000, "a new date");
});

test("services: the settings page and an open page asking for a new service at once read it once", async () => {
  const { B, fetch, settings } = multiSetup();
  await B.getCatalogue(settings);
  const from = fetch.calls.length;
  const both = { ...settings, services: [8, 337] };
  const [a, b] = await Promise.all([B.getCatalogue(both), B.getCatalogue(both)]);
  assert.deepEqual(discovered(fetch, from), ["337", "337"], "Disney Plus read once, Netflix not again");
  assert.deepEqual(plain(a), plain(b));
});

test("services: which ones wait under Show all, and why", async () => {
  const { B } = multiSetup();
  const h = (id, name, count) => B.serviceHidden({ id, name, count });
  assert.equal(h(2, "Apple TV Store"), "store");
  assert.equal(h(10, "Amazon Video"), "store");
  assert.equal(h(192, "YouTube"), "store");
  assert.equal(h(5555, "Some Film Store"), "store", "by name, in any country");
  assert.equal(h(188, "YouTube Premium"), "", "a subscription");
  assert.equal(h(2791, "JustWatch TV Beta"), "free");
  assert.equal(h(638, "Public Domain Movies"), "free");
  assert.equal(h(1796, "Netflix Standard with Ads"), "copy");
  assert.equal(h(2100, "Amazon Prime Video with Ads"), "copy");
  assert.equal(h(175, "Netflix Kids"), "copy");
  assert.equal(h(677, "Eventive", 7), "small");
  assert.equal(h(8, "Netflix", 9000), "");
  assert.equal(h(38, "BBC iPlayer", 693), "", "TMDB's other kinds of titles are not used: they are unreliable");
  assert.equal(h(8, "Netflix"), "", "not counted: kept");
  assert.equal(h(8, "Netflix", 49), "small");
  assert.equal(h(8, "Netflix", 50), "");
});
