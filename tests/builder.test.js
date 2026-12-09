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
  assert.deepEqual(plain(two), { k: "tv:2", t: "Pick One", o: "", y: "2024", l: "ko", g: ["Drama", "Romance"], v: 7.9, c: 300, p: 50, i: "", m: [3] });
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
