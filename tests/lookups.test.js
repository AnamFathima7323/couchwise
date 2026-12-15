"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeStorage, fakeFetch, loadScripts } = require("./helpers.js");

const plain = (v) => JSON.parse(JSON.stringify(v));

function setup(routes, initial) {
  const storage = fakeStorage({ settings: { omdbKey: "o", tmdbKey: "t".repeat(32) }, ...(initial || {}) });
  const fetch = fakeFetch(routes || (() => ({})));
  const ctx = loadScripts(["lib/core.js", "lib/api.js", "lib/lookups.js"], { storage, fetch });
  return { L: ctx.RLLookups, storage, fetch };
}

const omdbTitle = (over) => ({
  Response: "True",
  Title: "Dark",
  Year: "2017-2020",
  Type: "series",
  imdbID: "tt5753856",
  imdbRating: "8.7",
  imdbVotes: "498,123",
  Metascore: "N/A",
  Genre: "Crime, Drama, Mystery",
  Language: "German, English",
  Awards: "N/A",
  totalSeasons: "3",
  Ratings: [{ Source: "Rotten Tomatoes", Value: "95%" }],
  ...over
});

test("lookup shapes OMDb data and caches it", async () => {
  const { L, fetch } = setup((u) => (u.searchParams.get("t") === "Dark" ? omdbTitle() : { Response: "False", Error: "Movie not found!" }));
  const r = await L.lookup({ title: "Dark", kind: "series" });
  assert.deepEqual(plain(r), {
    found: true, imdbID: "tt5753856", title: "Dark", year: "2017-2020", kind: "series", imdb: 8.7, votes: 498123,
    rt: 95, metacritic: null, genres: ["Crime", "Drama", "Mystery"], languages: ["German", "English"], awards: "", seasons: 3
  });
  await L.lookup({ title: "Dark", kind: "series" });
  await L.lookup({ imdbID: "tt5753856" });
  assert.equal(fetch.calls.length, 1, "later lookups, by name or id, come from the cache");
  assert.equal((await L.lookup({ imdbID: "javascript:x" })).found, false);
  assert.equal((await L.lookup({ title: "  " })).found, false);
});

test("lookup falls back to search for exact titles only, and remembers misses", async () => {
  const { L, fetch } = setup((u) => {
    const p = u.searchParams;
    if (p.get("s") === "Thing") return { Response: "True", Search: [{ Title: "Other", imdbID: "tt0000001" }, { Title: "thing", imdbID: "tt0000003" }] };
    if (p.get("s")) return { Response: "True", Search: [{ Title: "Something Else Entirely", imdbID: "tt0000009" }] };
    if (p.get("i") === "tt0000003") return omdbTitle({ Title: "Thing", Year: "2020", imdbID: "tt0000003", Type: "movie", Ratings: [] });
    return { Response: "False", Error: "Movie not found!" };
  });
  const r = await L.lookup({ title: "Thing", year: "2020", kind: "movie" });
  assert.equal(r.imdbID, "tt0000003");
  assert.equal(r.rt, null);
  assert.deepEqual(plain(await L.lookup({ title: "Unrelated" })), { found: false });
  assert.ok(!fetch.calls.some((c) => c.url.searchParams.get("i") === "tt0000009"));
  const before = fetch.calls.length;
  await L.lookup({ title: "Unrelated" });
  assert.equal(fetch.calls.length, before);
});

test("lookup by name never returns a same-named title from another year", async () => {
  const { L, fetch } = setup((u) => {
    const p = u.searchParams;
    if (p.get("t") === "Bad Day" && !p.get("y")) return omdbTitle({ Title: "Bad Day", Year: "2008", Type: "movie", imdbID: "tt1000001", Genre: "Crime, Thriller" });
    if (p.get("s") === "Bad Day") return { Response: "True", Search: [{ Title: "Bad Day", Year: "2008", imdbID: "tt1000001" }, { Title: "Bad Day", Year: "2026", imdbID: "tt1000003" }] };
    if (p.get("i") === "tt1000003") return omdbTitle({ Title: "Bad Day", Year: "2026", Type: "movie", imdbID: "tt1000003", Genre: "Comedy, Family" });
    return { Response: "False", Error: "Movie not found!" };
  });
  const r = await L.lookup({ title: "Bad Day", year: "2026", kind: "movie" });
  assert.equal(r.imdbID, "tt1000003", "the search hit from the right year");
  assert.ok(!fetch.calls.some((c) => c.url.searchParams.get("i") === "tt1000001"), "the 2008 film is never fetched");
  assert.equal((await L.lookup({ title: "Bad Day", year: "2019", kind: "movie" })).found, false);
});

test("a wrong-year answer cached by an older version is looked up again", async () => {
  const stale = { found: true, imdbID: "tt1000001", title: "Bad Day", year: "2008", kind: "movie", genres: ["Crime"] };
  const { L, fetch } = setup(() => ({ Response: "False", Error: "Movie not found!" }), { "c:omdb:bad day|2026|movie": { v: stale, exp: Date.now() + 86400000 } });
  assert.equal((await L.lookup({ title: "Bad Day", year: "2026", kind: "movie" })).found, false);
  assert.ok(fetch.calls.length > 0, "it asked OMDb again");
});

test("lookup reports a missing key as an error with a code", async () => {
  const { L } = setup(() => ({}), { settings: {} });
  await assert.rejects(L.lookup({ title: "Dark" }), (e) => e.code === "nokey");
});

test("episodes: IMDb ratings, with TMDB's own rating unchanged where IMDb has none", async () => {
  const { L } = setup((u) => {
    if (u.hostname === "www.omdbapi.com") {
      const s = u.searchParams.get("Season");
      if (s === "1") return { Response: "True", Episodes: [1, 2, 3, 4, 5, 6].map((e) => ({ Episode: String(e), Title: "E" + e, imdbRating: e === 6 ? "N/A" : "8.0" })) };
      return { Response: "False", Error: "Series or episode not found!" };
    }
    if (u.pathname === "/3/find/tt5753856") return { tv_results: [{ id: 70523 }] };
    if (u.pathname === "/3/tv/70523/season/1") return { episodes: [1, 2, 3, 4, 5, 6].map((e) => ({ episode_number: e, vote_average: e === 6 ? 7.6 : 7.1, vote_count: 10 })) };
    return { status: 404, body: {} };
  });
  const r = await L.episodes({ imdbID: "tt5753856", seasons: 2 });
  assert.equal(r.seasons.length, 1);
  assert.deepEqual(plain(r.seasons[0].episodes[5]), { ep: 6, title: "E6", rating: 7.6, src: "tmdb" });
  assert.deepEqual(plain(await L.episodes({ imdbID: "bad" })), { seasons: [] });
});

test("episodes keep IMDb data when TMDB fails", async () => {
  const { L } = setup((u) => {
    if (u.hostname === "www.omdbapi.com") return { Response: "True", Episodes: [{ Episode: "1", Title: "A", imdbRating: "N/A" }] };
    return new TypeError("offline");
  });
  const r = await L.episodes({ imdbID: "tt5753856", seasons: 1 });
  assert.deepEqual(plain(r.seasons), [{ season: 1, episodes: [{ ep: 1, title: "A", rating: null }] }]);
});

test("details: TMDB's own tags, review count, ids; nothing derived from review text", async () => {
  const { L, fetch } = setup((u) => {
    if (u.pathname === "/3/tv/70523") return {
      id: 70523, name: "Dark", original_name: "Dark", original_language: "de", first_air_date: "2017-12-01", genres: [{ id: 18, name: "Drama" }, { id: 9648, name: "Mystery" }], overview: "A child goes missing.",
      poster_path: "/p.jpg", number_of_seasons: 3,
      keywords: { results: [{ name: "time travel" }, { name: "small town" }] },
      external_ids: { imdb_id: "tt5753856" },
      reviews: { total_results: 12, results: [{ content: "Gripping." }] }
    };
    return { status: 404, body: {} };
  });
  const d = await L.details({ key: "tv:70523" });
  assert.deepEqual(plain(d), {
    key: "tv:70523", type: "tv", id: 70523, title: "Dark", originalTitle: "Dark", originalLanguage: "de", year: "2017", genres: ["Drama", "Mystery"],
    overview: "A child goes missing.", poster: "/p.jpg", keywords: ["time travel", "small town"], reviewCount: 12, imdbID: "tt5753856", seasons: 3
  });
  await L.details({ key: "tv:70523" });
  assert.equal(fetch.calls.length, 1);
  assert.equal(await L.details({ key: "../etc" }), null);
});

test("imdbIdFor and scoresFor validate keys and ids", async () => {
  const { L } = setup((u) => {
    if (u.pathname === "/3/tv/1/external_ids") return { imdb_id: "tt5753856" };
    if (u.pathname.endsWith("/external_ids")) return { imdb_id: "<b>" };
    if (u.hostname === "www.omdbapi.com") return omdbTitle();
    return { status: 404, body: {} };
  });
  assert.equal(await L.imdbIdFor({ key: "tv:1" }), "tt5753856");
  assert.equal(await L.imdbIdFor({ key: "tv:2" }), null);
  assert.equal(await L.imdbIdFor({ key: "../etc" }), null);
  assert.equal((await L.scoresFor("tv:1")).imdb, 8.7);
  assert.deepEqual(plain(await L.scoresFor("tv:2")), { found: false });
});

test("cachedScores: only scores still cached; no IMDb id or an OMDb miss count as no score", async () => {
  const DAY = 86400000;
  const live = (v) => ({ v, exp: Date.now() + DAY });
  const { L, fetch } = setup(null, {
    "c:ids:tv:1": live("tt0000001"), // id and scores cached
    "c:omdb:tt0000001": live({ found: true, imdbID: "tt0000001", imdb: 8.1, rt: 90 }),
    "c:ids:tv:2": live(null), // TMDB has no IMDb id for it
    "c:ids:tv:3": live("tt0000003"), // OMDb did not know it
    "c:omdb:tt0000003": live({ found: false }),
    "c:ids:tv:4": live("tt0000004"), // scores expired: look them up again later
    "c:omdb:tt0000004": { v: { found: true, imdb: 7, rt: 50 }, exp: Date.now() - 1 },
    "c:ids:tv:5": { v: "tt0000005", exp: Date.now() - 1 }, // id expired
    "c:omdb:tt0000005": live({ found: true, imdb: 6, rt: 40 }),
    "c:ids:tv:6": live("tt0000001"), // two keys, one IMDb title
    "c:ids:tv:7": live("tt0000007"), // id cached, scores never looked up
    "c:ids:tv:8": live("tt0000008"), // found, but no RT score
    "c:omdb:tt0000008": live({ found: true, imdbID: "tt0000008", imdb: 5.5, rt: null })
  });
  const got = await L.cachedScores(["tv:1", "tv:2", "tv:3", "tv:4", "tv:5", "tv:6", "tv:7", "tv:8", "tv:9"]);
  assert.deepEqual(plain(Object.fromEntries(got)), {
    "tv:1": { imdb: 8.1, rt: 90 },
    "tv:2": { imdb: null, rt: null },
    "tv:3": { imdb: null, rt: null },
    "tv:6": { imdb: 8.1, rt: 90 },
    "tv:8": { imdb: 5.5, rt: null }
  });
  assert.equal(fetch.calls.length, 0, "reads the cache only");
  assert.equal((await L.cachedScores([])).size, 0);
});
