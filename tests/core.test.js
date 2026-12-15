"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../extension/src/lib/core.js");

test("norm compares titles loosely", () => {
  assert.equal(C.norm("  Amélie! "), "amelie");
  assert.equal(C.norm("Grey’s Anatomy"), "greys anatomy");
  assert.equal(C.norm("Locke & Key"), "locke and key");
  assert.equal(C.norm("Spider-Man: No Way Home"), "spider man no way home");
  assert.equal(C.norm(null), "");
  assert.equal(C.norm("사랑의 불시착"), "사랑의 불시착");
});

test("canonicalGenres unifies OMDb and TMDB names", () => {
  assert.deepEqual(C.canonicalGenres(["Sci-Fi & Fantasy", "Action & Adventure"]), ["Sci-Fi", "Fantasy", "Action", "Adventure"]);
  assert.deepEqual(C.canonicalGenres(["Science Fiction", "Sci-Fi"]), ["Sci-Fi"]);
  assert.deepEqual(C.canonicalGenres(["TV Movie", "Short", "Drama"]), ["Drama"]);
  assert.deepEqual(C.canonicalGenres(["Kids", "Family"]), ["Family"]);
  assert.deepEqual(C.canonicalGenres(["Something New"]), ["Something New"]);
  assert.deepEqual(C.canonicalGenres(undefined), []);
});

test("languageName", () => {
  assert.equal(C.languageName("ko"), "Korean");
  assert.equal(C.languageName("cn"), "Cantonese");
  assert.equal(C.languageName(""), "");
});

test("splitList drops N/A", () => {
  assert.deepEqual(C.splitList("English, Hindi"), ["English", "Hindi"]);
  assert.deepEqual(C.splitList("N/A"), []);
  assert.deepEqual(C.splitList(undefined), []);
});

test("parseHistoryTitle strips seasons and episodes", () => {
  assert.deepEqual(C.parseHistoryTitle('Brooklyn Nine-Nine: Season 5: "The Big House: Part 2"'), { show: "Brooklyn Nine-Nine", isEpisode: true });
  assert.deepEqual(C.parseHistoryTitle("Stranger Things: Stranger Things 4: Chapter One"), { show: "Stranger Things: Stranger Things 4", isEpisode: true });
  assert.deepEqual(C.parseHistoryTitle('Money Heist: Part 3: "Episode 1"'), { show: "Money Heist", isEpisode: true });
  assert.deepEqual(C.parseHistoryTitle("The Example Saga: The Return: Limited Series: “Winter”"), { show: "The Example Saga: The Return", isEpisode: true });
  assert.deepEqual(C.parseHistoryTitle("Sample Movie 2"), { show: "Sample Movie 2", isEpisode: false });
  assert.deepEqual(C.parseHistoryTitle("Mission: Impossible"), { show: "Mission: Impossible", isEpisode: false });
});

test("detectDateOrder and parseNetflixDate", () => {
  assert.equal(C.detectDateOrder(["1/2/26", "13/2/26"], "MDY"), "DMY");
  assert.equal(C.detectDateOrder(["1/2/26", "2/13/26"], "DMY"), "MDY");
  assert.equal(C.detectDateOrder(["2026-02-13"]), "YMD");
  assert.equal(C.detectDateOrder(["1/2/26"], "DMY"), "DMY");
  assert.equal(C.detectDateOrder(["junk"], undefined), "MDY");
  assert.equal(C.parseNetflixDate("8/12/26", "DMY"), "2026-12-08");
  assert.equal(C.parseNetflixDate("12/8/26", "MDY"), "2026-12-08");
  assert.equal(C.parseNetflixDate("2026-12-08", "DMY"), "2026-12-08");
  assert.equal(C.parseNetflixDate("08.12.2026", "DMY"), "2026-12-08");
  assert.equal(C.parseNetflixDate("13/13/26", "DMY"), "");
  assert.equal(C.parseNetflixDate("yesterday", "DMY"), "");
});

test("localeDateOrder", () => {
  assert.equal(C.localeDateOrder("en-US"), "MDY");
  assert.equal(C.localeDateOrder("en-GB"), "DMY");
  assert.equal(C.localeDateOrder("ja-JP"), "YMD");
  assert.equal(C.localeDateOrder("not a locale!!"), "MDY");
});

test("aggregateHistory groups episodes by show", () => {
  const rows = [
    { title: 'Dark: Season 1: "Secrets"', date: "2024-01-02" },
    { title: 'Dark: Season 1: "Lies"', date: "2024-01-03" },
    { title: 'Dark: Season 2: "Beginnings"', date: "2024-03-01" },
    { title: "Glass Onion", date: "2023-05-05" },
    { title: "", date: "2023-05-05" }
  ];
  assert.deepEqual(C.aggregateHistory(rows), [
    { title: "Dark", n: 3, kind: "series", first: "2024-01-02", last: "2024-03-01" },
    { title: "Glass Onion", n: 1, kind: "movie", first: "2023-05-05", last: "2023-05-05" }
  ]);
  assert.deepEqual(C.aggregateHistory(undefined), []);
});

test("parseCsv handles quotes, commas, CRLF and a BOM", () => {
  const text = '﻿Title,Date\r\n"Show: Season 1: ""Pilot, Part 1""",1/2/26\r\nFilm,13/2/26\r\n';
  assert.deepEqual(C.parseCsv(text), [
    ["Title", "Date"],
    ['Show: Season 1: "Pilot, Part 1"', "1/2/26"],
    ["Film", "13/2/26"]
  ]);
});

test("historyFromCsv", () => {
  const rows = C.historyFromCsv('Title,Date\n"Show: Season 1: ""Pilot""",1/2/26\nFilm,13/2/26\n', "MDY");
  assert.deepEqual(rows, [
    { title: 'Show: Season 1: "Pilot"', date: "2026-02-01" },
    { title: "Film", date: "2026-02-13" }
  ]);
  assert.throws(() => C.historyFromCsv("Name,When\nx,1/1/26"), /Title/);
  assert.deepEqual(C.historyFromCsv(""), []);
});

test("engagementWeight", () => {
  const today = "2026-12-01";
  assert.equal(C.engagementWeight({ kind: "series", n: 1, last: "2026-11-01" }, today), 0.195);
  assert.equal(C.engagementWeight({ kind: "series", n: 40, last: "2020-01-01" }, today), 0.8);
  assert.equal(C.engagementWeight({ kind: "movie", n: 1, last: "2024-06-01" }, today), 0.6);
  assert.equal(C.engagementWeight({ kind: "movie", n: 1, rating: -1 }, today), -0.8);
  assert.equal(C.engagementWeight({ kind: "series", n: 1, rating: 2, last: "" }, today), 1.3);
  assert.equal(C.engagementWeight({ kind: "series", n: 1, rating: 1 }, today), 0.7);
});

test("buildTaste and affinity", () => {
  const taste = C.buildTaste([
    { weight: 1, genres: ["Drama", "Romance"], languages: ["Korean"], kind: "series", n: 16 },
    { weight: 0.5, genres: ["Comedy"], languages: ["English"], kind: "movie", n: 1 },
    { weight: -0.8, genres: ["Horror"], languages: ["English"], kind: "movie", n: 1 }
  ]);
  assert.equal(taste.genres.Drama, 1);
  assert.equal(taste.genres.Comedy, 0.5);
  assert.equal(taste.genres.Horror, undefined);
  assert.equal(taste.languages.Korean, 1);
  assert.ok(taste.kinds.series > taste.kinds.movie);
  const a = C.affinity(taste, { genres: ["Drama"], languages: ["Korean"], kind: "series" });
  const b = C.affinity(taste, { genres: ["Horror"], languages: ["Spanish"], kind: "movie" });
  assert.ok(a > 0.9 && a <= 1);
  assert.ok(b < 0.1);
  assert.equal(C.affinity(null, {}), 0);
  assert.equal(C.affinity(taste, {}), 0.05);
});

test("scoreRecommendations keeps titles on Netflix and not yet watched", () => {
  const sources = [
    { key: "tv:1", title: "Binged Show", weight: 1, n: 20 },
    { key: "movie:2", title: "One Film", weight: 1, n: 1 },
    { key: "tv:3", title: "Disliked", weight: -0.8, n: 2 }
  ];
  const lists = {
    "tv:1": ["tv:10", "tv:11", "tv:99", "tv:1"],
    "movie:2": ["movie:20", "tv:10"],
    "tv:3": ["tv:30"]
  };
  const available = new Set(["tv:10", "tv:11", "movie:20", "tv:30", "tv:1"]);
  const watched = new Set(["tv:11"]);
  const recs = C.scoreRecommendations(sources, lists, available, watched, 10);
  assert.deepEqual(recs.map((r) => r.key), ["tv:10", "movie:20"]);
  assert.equal(recs[0].score, 1);
  assert.deepEqual(recs[0].because, ["Binged Show", "One Film"]);
  assert.ok(recs[1].score < 1);
  assert.deepEqual(C.scoreRecommendations([], {}, new Set(), new Set()), []);
});

test("personalMatch and rankScore", () => {
  const profile = { taste: { genres: { Drama: 1 }, languages: { English: 1 }, kinds: { series: 1 } }, recIndex: { "tv:5": { score: 1, because: ["A", "B"] } } };
  assert.deepEqual(C.personalMatch(profile, {}, "tv:5"), { rec: true, pct: 100, why: "A and B" });
  const m = C.personalMatch(profile, { genres: ["Drama"], languages: ["English"], kind: "series" }, "tv:6");
  assert.deepEqual(m, { rec: false, pct: 65, why: "" });
  // taste only: ratings do not matter
  assert.equal(C.rankScore(0.8, 4, true, 0), 0.8);
  // ratings only for a non-pick: just the rating, with the low-rating penalty
  assert.ok(Math.abs(C.rankScore(0.8, 9, false, 100) - 0.9) < 1e-9);
  assert.ok(C.rankScore(0.8, 5, false, 100) < 0.5 * 0.8);
  // a pick from favourites keeps half its taste weight even at full ratings
  assert.ok(C.rankScore(1, 5, true, 100) > C.rankScore(1, 5, false, 100));
  // missing rating counts as 6
  assert.equal(C.rankScore(0.5, null, false, 50), C.rankScore(0.5, 6, false, 50));
});

test("fillEpisodeGaps shifts TMDB to the IMDb scale", () => {
  const seasons = [{ season: 1, episodes: [1, 2, 3, 4, 5, 6].map((ep) => ({ ep, rating: ep === 6 ? null : 8 })) }];
  const tmdb = { "1:1": 7, "1:2": 7, "1:3": 7, "1:4": 7.2, "1:5": 6.8, "1:6": 7.5 };
  C.fillEpisodeGaps(seasons, tmdb);
  assert.deepEqual(seasons[0].episodes[5], { ep: 6, rating: 8.5, src: "tmdb" });
  assert.equal(seasons[0].episodes[0].src, undefined);
  // too few pairs: no shift
  const few = [{ season: 1, episodes: [{ ep: 1, rating: null }] }];
  C.fillEpisodeGaps(few, { "1:1": 7.25 });
  assert.equal(few[0].episodes[0].rating, 7.3);
  // clamped to 1..10
  const high = [{ season: 1, episodes: [1, 2, 3, 4, 5, 6].map((ep) => ({ ep, rating: ep === 6 ? null : 10 })) }];
  C.fillEpisodeGaps(high, { "1:1": 7, "1:2": 7, "1:3": 7, "1:4": 7, "1:5": 7, "1:6": 9.5 });
  assert.equal(high[0].episodes[5].rating, 10);
});

test("moods, helpers", () => {
  // catalogue titles carry their moods, which decide
  assert.ok(C.moodMatches("Emotional", { genres: ["Drama"], moods: ["Emotional", "Romantic"] }));
  assert.ok(!C.moodMatches("Mind-bending", { genres: ["Fantasy", "Animation"], moods: ["Light and funny"] }));
  assert.ok(!C.moodMatches("Emotional", { genres: ["Drama"], moods: [] }));
  // without moods (search results), genres decide, and some genres rule a mood out
  assert.ok(C.moodMatches("Light and funny", { genres: ["Comedy"] }));
  assert.ok(!C.moodMatches("Light and funny", { genres: ["Comedy", "Horror"] }));
  assert.ok(!C.moodMatches("Mind-bending", { genres: ["Fantasy", "Animation", "Family"] }));
  assert.ok(C.moodMatches("Unknown mood", {}));
  assert.deepEqual(C.moodsFromKeywords([156924, 9672, 1]), ["Emotional", "Real stories"]);
  const qs = C.moodQueries();
  assert.ok(qs.every((q) => (q.type === "tv" || q.type === "movie") && C.MOOD_NAMES[q.mood] && (q.params.with_keywords || q.params.with_genres)));
  // affinity: a profile that loves emotional titles prefers them
  const taste = { genres: { Drama: 1 }, languages: { Korean: 1 }, kinds: { series: 1 }, moods: { Emotional: 1 } };
  const base = { genres: ["Drama"], languages: ["Korean"], kind: "series" };
  assert.ok(C.affinity(taste, { ...base, moods: ["Emotional"] }) > C.affinity(taste, { ...base, moods: ["Tense and gripping"] }));
  assert.equal(C.languageName("xx"), ""); // TMDB's "no language"
  assert.equal(C.languageName("ko"), "Korean");
  assert.ok(C.isImdbId("tt0111161"));
  assert.ok(!C.isImdbId("tt1"));
  assert.ok(!C.isImdbId("javascript:alert(1)"));
  assert.equal(C.num("1,234"), 1234);
  assert.equal(C.num("N/A"), null);
  assert.equal(C.num(undefined), null);
  assert.equal(C.fmtVotes(2500000), "2.5M");
  assert.equal(C.fmtVotes(12345), "12K");
  assert.equal(C.fmtVotes(999), "999");
  assert.equal(C.average([1, null, 3]), 2);
  assert.equal(C.average([]), null);
});

test("ratingLinks picks sites by original language", () => {
  const ko = C.ratingLinks({ title: "Crash Landing on You", originalTitle: "사랑의 불시착", language: "ko", kind: "series" });
  assert.deepEqual(ko.map((l) => l.site), ["MyDramaList", "Naver", "Watcha Pedia"]);
  assert.match(ko[1].url, /^https:\/\/search\.naver\.com\/search\.naver\?query=%EC%82%AC/);
  const hi = C.ratingLinks({ title: "Laapataa Ladies", language: "Hindi", kind: "movie", year: "2024" });
  assert.deepEqual(hi.map((l) => l.site), ["MocTale", "Letterboxd"]);
  assert.ok(hi[0].url.includes("site%3Amoctale.in"));
  assert.deepEqual(C.ratingLinks({ title: "Dark", language: "de", kind: "series" }), []);
  assert.deepEqual(C.ratingLinks({ title: "", language: "ko" }), []);
  assert.deepEqual(C.ratingLinks({ title: "Hidden Love", language: "zh", kind: "series" }).map((l) => l.site), ["MyDramaList"]);
  // titles are encoded, never raw
  const odd = C.ratingLinks({ title: 'a"/<b>&c', language: "ko", kind: "movie" });
  for (const l of odd) assert.ok(!/[<>"]/.test(l.url) && /^https:\/\//.test(l.url));
  assert.equal(C.languageCode("Korean"), "ko");
  assert.equal(C.languageCode("ta"), "ta");
  assert.equal(C.languageCode("Klingon"), "");
});

test("downloaded history: episodes group into shows, films stay whole", () => {
  const rows = [
    { title: "Friends: Season 1: The One Where Monica Gets a Roommate", date: "2026-01-01" },
    { title: "Friends: Season 1: The One with the Sonogram at the End", date: "2026-01-01" },
    { title: "A Drama: Limited Series: Episode 1", date: "2026-02-01" },
    { title: "A Drama: Limited Series: Episode 2", date: "2026-02-02" },
    { title: "Guardian: The Lonely and Great God: Limited Series: Episode 1", date: "2026-03-01" },
    { title: "No Seasons Show: Rebellion", date: "2026-04-01" },
    { title: "No Seasons Show: Betrayal", date: "2026-04-01" },
    { title: "No Seasons Show: Love", date: "2026-04-02" },
    { title: "Franchise: First Film", date: "2020-01-01" },
    { title: "Franchise: Second Film", date: "2024-01-01" },
    { title: "Big Film: Part 1", date: "2025-01-01" },
    { title: "Docuseries: Part 2: The End", date: "2025-02-01" },
    { title: " : Episode 1", date: "2025-03-01" },
    { title: "Upside: Upside 4: Chapter One: The Club", date: "2025-04-01" },
    { title: "Upside: Upside 4: Chapter Two: The Crawl", date: "2025-04-01" },
    { title: "Upside: Upside 5: Chapter One: The Return", date: "2025-12-01" },
    { title: "Sampled Show: Episode 1", date: "2025-05-01" }
  ];
  const got = Object.fromEntries(C.aggregateHistory(rows).map((i) => [i.title, i.kind + " " + i.n]));
  assert.deepEqual(got, {
    Friends: "series 2",
    "A Drama": "series 2",
    "Guardian: The Lonely and Great God": "series 1",
    "No Seasons Show": "series 3",
    "Franchise: First Film": "movie 1",
    "Franchise: Second Film": "movie 1",
    "Big Film: Part 1": "movie 1",
    Docuseries: "series 1",
    Upside: "series 3",
    "Sampled Show": "series 1"
  });
});

test("yearFits compares OMDb's first year with TMDB's year", () => {
  assert.equal(C.yearFits("2008", "2026", "movie"), false);
  assert.equal(C.yearFits("2025", "2026", "movie"), true);
  assert.equal(C.yearFits("2017\u20132020", "2017", "series"), true);
  assert.equal(C.yearFits("2017\u20132020", "2018", "series"), true, "TMDB and IMDb can differ by a year");
  assert.equal(C.yearFits("2017\u20132020", "2020", "series"), false, "TMDB's year for a show is its first season's");
  assert.equal(C.yearFits("2019\u2013", "2019", "series"), true);
  // seen live in the UAE catalogue: a 2026 show named Gift and OMDb's Gift (1997-)
  assert.equal(C.yearFits("1997\u2013", "2026", "series"), false, "a show running since 1997 is not a new show of that name");
  assert.equal(C.yearFits("2019-", "2026", "series"), false);
  assert.equal(C.yearFits("2019", "2026", "series"), false);
  assert.equal(C.yearFits("2008", "", "movie"), true);
  assert.equal(C.yearFits("N/A", "2026", "movie"), true);
});

test("yearBounds and yearIn: any, recent, decade and custom ranges", () => {
  assert.equal(C.yearBounds("", "", "", 2026), null);
  assert.deepEqual(C.yearBounds("recent:1", "", "", 2026), [2026, 2026]);
  assert.deepEqual(C.yearBounds("recent:5", "", "", 2026), [2022, 2026]);
  assert.deepEqual(C.yearBounds("decade:1990", "", "", 2026), [1990, 1999]);
  assert.deepEqual(C.yearBounds("custom", "2010", "2015", 2026), [2010, 2015]);
  assert.deepEqual(C.yearBounds("custom", "2015", "2010", 2026), [2010, 2015], "a reversed range is swapped");
  assert.deepEqual(C.yearBounds("custom", "2012", "2012", 2026), [2012, 2012], "one year");
  assert.deepEqual(C.yearBounds("custom", "2010", "", 2026), [2010, Infinity]);
  assert.deepEqual(C.yearBounds("custom", "", "1999", 2026), [-Infinity, 1999]);
  assert.equal(C.yearBounds("custom", "", "", 2026), null);
  assert.equal(C.yearBounds("decade:x", "", "", 2026), null);
  assert.equal(C.yearIn("1995", [1990, 1999]), true);
  assert.equal(C.yearIn("2000", [1990, 1999]), false);
  assert.equal(C.yearIn("", [1990, 1999]), false, "no year: left out once a year is chosen");
  assert.equal(C.yearIn("", null), true);
});
