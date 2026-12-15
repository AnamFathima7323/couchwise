// Test data for the page tests: a made-up Netflix catalogue, fake TMDB and OMDb servers
// that answer from it, and two profiles. Every value is derived from the title's number,
// so the tests can work out what the page should show without asking the page.
"use strict";
const path = require("node:path");
const C = require(path.join(__dirname, "..", "..", "extension", "src", "lib", "core.js"));

const REGION = "AE";
const COUNT = 70; // more than one page of 60 cards, so "Show more" is exercised
const NETFLIX = 8;
const DISNEY = 337;
const EXTRA = 5; // titles on Disney Plus only, past the 70 Netflix ones
// the services TMDB lists in the region, in its order; more than 12, so "Show all" is exercised
const SERVICES = [
  { id: NETFLIX, name: "Netflix" },
  { id: DISNEY, name: "Disney Plus" },
  { id: 9, name: "Amazon Prime Video" },
  ...Array.from({ length: 12 }, (_, k) => ({ id: 1000 + k, name: "Service " + String.fromCharCode(65 + k) })),
  // listed under "Show all" with a reason: a store, a free channel, a copy of a plan, and a tiny service
  { id: 2, name: "Apple TV Store", hidden: "store" },
  { id: 2791, name: "JustWatch TV Beta", hidden: "free" },
  { id: 1796, name: "Netflix Standard with Ads", hidden: "copy" },
  { id: 999, name: "Tiny Films", hidden: "small" }
];
// what TMDB reports as the number of subscription titles (total_results): small for Tiny Films only
const TOTAL = (id) => (id === 999 ? 4 : 1000);

const GENRES = { 18: "Drama", 35: "Comedy", 28: "Action", 99: "Documentary", 10749: "Romance", 80: "Crime", 878: "Science Fiction", 10765: "Sci-Fi & Fantasy" };
const GENRE_IDS = Object.keys(GENRES).map(Number);
const LANGS = ["en", "ko", "hi", "xx", "es"];

function title(i) {
  const id = 100 + i;
  const type = i % 2 ? "tv" : "movie";
  const gids = [...new Set([GENRE_IDS[i % GENRE_IDS.length], GENRE_IDS[(i * 3 + 1) % GENRE_IDS.length]])];
  const moods = i % 4 === 0 ? undefined : i % 9 === 0 ? [] : [...new Set([i % 7, (i + 2) % 7])].sort((a, b) => a - b);
  return {
    i,
    id,
    type,
    key: type + ":" + id,
    name: i === 7 ? "Café: Ünïcode \"Quotes\"" : "Title " + i,
    original: i === 3 ? "제목 셋" : "Title " + i,
    year: i % 11 === 0 ? "" : String(1990 + ((i * 13) % 37)), // 1990 to 2026, decade edges included
    lang: LANGS[(i * 2) % LANGS.length],
    gids,
    genres: C.canonicalGenres(gids.map((g) => GENRES[g])),
    vote: Math.round((5 + ((i * 37) % 40) / 10) * 10) / 10,
    votes: i % 13 === 0 ? 5 : 100 + i,
    popularity: i % 10 === 3 ? 1000 - (i - 1) * 10 : 1000 - i * 10, // every tenth title ties with the one before
    poster: "/p" + i + ".jpg",
    moods,
    // every Netflix title (i < 70) is on Netflix, every third also on Disney Plus; the rest are Disney Plus only
    services: i >= COUNT ? [DISNEY] : i % 3 === 0 ? [NETFLIX, DISNEY] : [NETFLIX],
    // OMDb side
    imdbID: id % 17 === 0 ? null : "tt" + String(1000000 + id),
    imdb: id % 5 === 0 ? null : Math.round((5 + ((id * 13) % 45) / 10) * 10) / 10,
    rt: id % 3 === 0 ? null : (id * 7) % 100,
    metacritic: id % 4 === 0 ? (id * 3) % 100 : null
  };
}

const TITLES = Array.from({ length: COUNT }, (_, i) => title(i)); // the Netflix ones
const ALL = [...TITLES, ...Array.from({ length: EXTRA }, (_, k) => title(COUNT + k))];
const byKey = new Map(ALL.map((t) => [t.key, t]));
const byImdb = new Map(ALL.filter((t) => t.imdbID).map((t) => [t.imdbID, t]));
const NAMES = Object.fromEntries(SERVICES.map((s) => [s.id, s.name]));

/** The titles on any of these services. */
const titlesOn = (services) => ALL.filter((t) => t.services.some((s) => services.includes(s)));

/** The catalogue as the extension stores it, for these services (Netflix if none given). */
function storedCatalogue(at, services) {
  const ids = (services || [NETFLIX]).slice().sort((a, b) => a - b);
  return {
    v: 3,
    region: REGION,
    services: ids,
    names: Object.fromEntries(ids.map((id) => [id, NAMES[id]])),
    at: at || Date.now(),
    items: titlesOn(ids).map((t) => {
      const it = { k: t.key, t: t.name, o: t.original, y: t.year, l: t.lang, g: t.genres, v: t.vote, c: t.votes, p: t.popularity, i: t.poster, s: t.services.filter((s) => ids.includes(s)) };
      if (t.moods) it.m = t.moods;
      return it;
    })
  };
}

/** The same catalogue as saved before services existed (format 2, Netflix only). */
function oldCatalogue(at) {
  const c = storedCatalogue(at);
  return { v: 2, region: c.region, at: c.at, items: c.items.map(({ s, ...rest }) => rest) };
}

function profile(id, name, extra) {
  return {
    id,
    name,
    builtAt: Date.now(),
    region: REGION,
    stats: { rows: 40, titles: 20, matched: 18, rated: 0 },
    taste: { genres: { Drama: 1, Comedy: 0.5, Crime: 0.2 }, languages: { Korean: 1, English: 0.6 }, kinds: { series: 1, movie: 0.4 }, moods: { Emotional: 1, Romantic: 0.5 } },
    watched: {},
    watchedTitles: {},
    recs: [],
    unmatched: [],
    ...(extra || {})
  };
}

const PROFILES = {
  me: profile("me", "Me", {
    watched: { [TITLES[1].key]: 12, [TITLES[4].key]: 1, [TITLES[9].key]: 30, [TITLES[16].key]: 1, [TITLES[25].key]: 5, [TITLES[30].key]: -1 },
    watchedTitles: { [C.norm(TITLES[36].name)]: 1 },
    recs: [
      { key: TITLES[2].key, score: 0.5, because: ["Title 1"] },
      { key: TITLES[5].key, score: 0.9, because: ["Title 1", "Title 9"] },
      { key: TITLES[8].key, score: 0.1, because: ["Title 25"] }
    ]
  }),
  home: profile("home", "Home", {
    taste: { genres: { Documentary: 1, Action: 0.7 }, languages: { Hindi: 1 }, kinds: { movie: 1 }, moods: { "Real stories": 1 } },
    watched: { [TITLES[2].key]: 1 },
    recs: [{ key: TITLES[10].key, score: 0.7, because: ["Title 2"] }]
  })
};

function omdbBody(t) {
  const ratings = [{ Source: "Internet Movie Database", Value: t.imdb != null ? t.imdb + "/10" : "N/A" }];
  if (t.rt != null) ratings.push({ Source: "Rotten Tomatoes", Value: t.rt + "%" });
  return {
    Response: "True",
    imdbID: t.imdbID,
    Title: t.name,
    Year: t.year,
    Type: t.type === "tv" ? "series" : "movie",
    imdbRating: t.imdb != null ? t.imdb.toFixed(1) : "N/A",
    imdbVotes: "12,345",
    Ratings: ratings,
    Metascore: t.metacritic != null ? String(t.metacritic) : "N/A",
    Genre: "Drama",
    Language: "English",
    Awards: t.i % 6 === 0 ? "Won 2 awards" : "N/A",
    totalSeasons: t.type === "tv" ? "2" : undefined
  };
}

/**
 * Episode ratings: season 1 fully rated on IMDb, season 2 mostly blank with a few TMDB fills.
 * blank: season 1 is blank too, so most of the grid has no rating.
 */
function omdbSeason(t, s, blank) {
  const n = s === 1 ? 6 : 8;
  return {
    Response: "True",
    Episodes: Array.from({ length: n }, (_, k) => ({ Episode: String(k + 1), Title: "Ep " + (k + 1), imdbRating: s === 1 && !blank ? (7 + k / 10).toFixed(1) : k === 0 ? "8.5" : "N/A" }))
  };
}

/**
 * Fake TMDB + OMDb. opts.fail: {path regexp: status} to make calls fail; opts.omdbDown makes
 * every OMDb call fail; opts.blankEpisodes leaves most episodes unrated; opts.log collects every URL.
 */
function routes(opts) {
  const o = opts || {};
  const answer = serve(o);
  // slow: every reply waits a turn of the event loop, like a real network
  return o.slow ? (u) => new Promise((r) => setTimeout(() => r(answer(u)), 1)) : answer;
}

function serve(o) {
  return (u) => {
    if (o.log) o.log.push(u.href);
    for (const [re, status] of Object.entries(o.fail || {})) if (new RegExp(re).test(u.pathname + u.search)) return { status, body: { status_message: "failed" } };
    if (u.hostname === "www.omdbapi.com") {
      if (o.omdbDown) return { status: 500, body: {} };
      if (o.omdbBadKey) return { status: 401, body: { Response: "False", Error: "Invalid API key!" } };
      if (o.omdbLimit) return { status: 401, body: { Response: "False", Error: "Request limit reached!" } };
      const id = u.searchParams.get("i");
      if (id === "tt0111161") return { Response: "True", imdbID: id, Title: "The Shawshank Redemption", imdbRating: "9.3", Ratings: [] };
      const t = byImdb.get(id);
      if (!t) return { Response: "False", Error: "Incorrect IMDb ID." };
      const season = u.searchParams.get("Season");
      if (season) return omdbSeason(t, Number(season), o.blankEpisodes);
      return omdbBody(t);
    }
    const p = u.pathname.replace(/^\/3/, "");
    if (p === "/configuration") return { images: {} };
    if (p === "/watch/providers/tv" || p === "/watch/providers/movie")
      return { results: SERVICES.map((s, k) => ({ provider_id: s.id, provider_name: s.name, logo_path: "/l" + s.id + ".jpg", display_priorities: { [REGION]: k + 1 } })) };
    if (p === "/genre/tv/list" || p === "/genre/movie/list") return { genres: Object.entries(GENRES).map(([id, name]) => ({ id: Number(id), name })) };
    const disc = p.match(/^\/discover\/(tv|movie)$/);
    if (disc) {
      const type = disc[1];
      // mood searches: a title is found by a mood search when the fixture gives it that mood
      const mood = C.moodQueries().find((q) => q.type === type && Object.entries(q.params).every(([k, v]) => u.searchParams.get(k) === String(v)));
      const on = (u.searchParams.get("with_watch_providers") || "").split("|").map(Number);
      const pool = titlesOn(on).filter((t) => t.type === type && (u.searchParams.get("with_keywords") || u.searchParams.get("with_genres") ? mood && (t.moods || []).includes(mood.mood) : true));
      const page = Number(u.searchParams.get("page") || 1);
      const per = 20;
      return {
        page,
        total_results: on.length === 1 ? TOTAL(on[0]) : pool.length,
        total_pages: Math.max(1, Math.ceil(pool.length / per)),
        results: pool.slice((page - 1) * per, page * per).map((t) => ({
          id: t.id,
          name: t.type === "tv" ? t.name : undefined,
          title: t.type === "movie" ? t.name : undefined,
          original_name: t.original,
          original_title: t.original,
          first_air_date: t.type === "tv" && t.year ? t.year + "-01-01" : "",
          release_date: t.type === "movie" && t.year ? t.year + "-01-01" : "",
          original_language: t.lang,
          genre_ids: t.gids,
          vote_average: t.vote,
          vote_count: t.votes,
          popularity: t.popularity,
          poster_path: t.poster
        }))
      };
    }
    if (p === "/search/multi") {
      const q = C.norm(u.searchParams.get("query"));
      const hits = ALL.filter((t) => C.norm(t.name).includes(q) || (q === "outside" && false));
      const outside = q.includes("outside") ? [{ media_type: "movie", id: 9001, title: "Outside Film", original_language: "fr", genre_ids: [18], vote_average: 7.1, vote_count: 400, popularity: 5, release_date: "2001-02-03", poster_path: "/o.jpg" }] : [];
      return {
        results: [
          { media_type: "person", id: 1, name: q },
          ...outside,
          ...hits.map((t) => ({ media_type: t.type, id: t.id, name: t.name, title: t.name, original_language: t.lang, genre_ids: t.gids, vote_average: t.vote, vote_count: t.votes, popularity: t.popularity, poster_path: t.poster }))
        ]
      };
    }
    const ext = p.match(/^\/(tv|movie)\/(\d+)\/external_ids$/);
    if (ext) {
      const t = byKey.get(ext[1] + ":" + ext[2]);
      return { imdb_id: t ? t.imdbID : null };
    }
    const kw = p.match(/^\/(tv|movie)\/(\d+)\/keywords$/);
    if (kw) return { keywords: [], results: [] };
    const rec = p.match(/^\/(tv|movie)\/(\d+)\/recommendations$/);
    if (rec) {
      const n = Number(rec[2]);
      return { page: 1, total_pages: 1, results: TITLES.filter((t) => (t.id + n) % 5 === 0).slice(0, 6).map((t) => ({ media_type: t.type, id: t.id })) };
    }
    const season = p.match(/^\/tv\/(\d+)\/season\/(\d+)$/);
    if (season) return { episodes: Array.from({ length: 8 }, (_, k) => ({ episode_number: k + 1, vote_average: k === 1 ? 7.7 : 0, vote_count: k === 1 ? 10 : 0 })) };
    const find = p.match(/^\/find\/(tt\d+)$/);
    if (find) {
      const t = byImdb.get(find[1]);
      return { tv_results: t && t.type === "tv" ? [{ id: t.id }] : [], movie_results: t && t.type === "movie" ? [{ id: t.id }] : [] };
    }
    const det = p.match(/^\/(tv|movie)\/(\d+)$/);
    if (det) {
      const t = byKey.get(det[1] + ":" + det[2]);
      if (!t) return { status: 404, body: { status_message: "not found" } };
      return {
        id: t.id,
        name: t.name,
        title: t.name,
        original_name: t.original,
        original_title: t.original,
        original_language: t.lang,
        first_air_date: t.year ? t.year + "-01-01" : "",
        genres: t.gids.map((g) => ({ id: g, name: GENRES[g] })),
        overview: "Overview of " + t.name,
        poster_path: t.poster,
        number_of_seasons: t.type === "tv" ? 2 : undefined,
        keywords: { keywords: [{ id: 1, name: "tag one" }, { id: 2, name: "tag two" }], results: [{ id: 1, name: "tag one" }, { id: 2, name: "tag two" }] },
        external_ids: { imdb_id: t.imdbID },
        reviews: { total_results: t.i % 3 }
      };
    }
    return { status: 404, body: { status_message: "no route " + p } };
  };
}

module.exports = { REGION, COUNT, NETFLIX, DISNEY, SERVICES, NAMES, TITLES, ALL, titlesOn, byKey, PROFILES, storedCatalogue, oldCatalogue, routes, profile };
