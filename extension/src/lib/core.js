/*
 * Couchwise: pure logic shared by every part of the extension.
 * No browser APIs here, so everything in this file is covered by the Node tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RLCore = api;
})(typeof self !== "undefined" ? self : globalThis, function () {
  "use strict";

  const DAY_MS = 24 * 60 * 60 * 1000;

  /** Lower-case, accent-free, punctuation-free form used to compare titles. */
  function norm(s) {
    return String(s == null ? "" : s)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/&/g, " and ")
      .replace(/'/g, "")
      .replace(/[^\p{L}\p{N} ]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .normalize("NFC");
  }

  // ---------- genres and languages ----------

  // OMDb and TMDB name genres differently; everything is mapped onto one vocabulary.
  const GENRE_MAP = {
    "action": "Action",
    "adventure": "Adventure",
    "action and adventure": ["Action", "Adventure"],
    "animation": "Animation",
    "biography": "Biography",
    "comedy": "Comedy",
    "crime": "Crime",
    "documentary": "Documentary",
    "drama": "Drama",
    "family": "Family",
    "kids": "Family",
    "fantasy": "Fantasy",
    "sci fi and fantasy": ["Sci-Fi", "Fantasy"],
    "science fiction": "Sci-Fi",
    "sci fi": "Sci-Fi",
    "history": "History",
    "horror": "Horror",
    "music": "Music",
    "musical": "Music",
    "mystery": "Mystery",
    "news": "News",
    "reality": "Reality",
    "reality tv": "Reality",
    "game show": "Reality",
    "romance": "Romance",
    "soap": "Drama",
    "sport": "Sport",
    "talk": "Talk",
    "talk show": "Talk",
    "thriller": "Thriller",
    "tv movie": null,
    "war": "War",
    "war and politics": "War",
    "western": "Western",
    "short": null,
    "adult": null,
    "film noir": "Crime"
  };

  function canonicalGenres(names) {
    const out = new Set();
    for (const n of names || []) {
      const key = norm(n);
      const mapped = Object.prototype.hasOwnProperty.call(GENRE_MAP, key) ? GENRE_MAP[key] : n && String(n).trim();
      if (!mapped) continue;
      for (const g of [].concat(mapped)) out.add(g);
    }
    return [...out];
  }

  let languageNames = null;
  /** "ko" -> "Korean". Falls back to the code when the runtime has no name for it. */
  function languageName(code) {
    // TMDB's "xx" means "no spoken language" (silent films, music, nature footage): not a language to list
    if (!code || code === "xx") return "";
    if (code === "cn") return "Cantonese"; // TMDB uses "cn" for Cantonese
    try {
      if (!languageNames) languageNames = new Intl.DisplayNames(["en"], { type: "language" });
      return languageNames.of(code) || code;
    } catch (_) {
      return code;
    }
  }

  /** OMDb lists every audio language; the first one is the original. */
  function splitList(s) {
    return String(s || "")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => x && x !== "N/A");
  }

  // ---------- Netflix viewing history ----------

  // Season-like suffixes Netflix adds before the episode name, in several shapes.
  const SEASON_SUFFIX = /:\s*(?:Season|Series|Part|Volume|Vol\.|Book|Chapter|Collection|Limited Series|Miniseries|Mini-Series)(?:\s+[\p{L}\p{N}.\- ]+)?$/iu;
  const EPISODE_SUFFIX = /:\s*["“].*["”]\s*$/u;

  /**
   * Splits a viewing-activity title such as
   *   `Brooklyn Nine-Nine: Season 5: "The Big House: Part 2"`
   * into the show name and whether it is an episode.
   */
  function parseHistoryTitle(text) {
    let t = String(text || "").replace(/\s+/g, " ").trim();
    let isEpisode = false;
    if (EPISODE_SUFFIX.test(t)) {
      t = t.replace(EPISODE_SUFFIX, "");
      isEpisode = true;
    }
    for (let i = 0; i < 2 && SEASON_SUFFIX.test(t); i++) {
      t = t.replace(SEASON_SUFFIX, "");
      isEpisode = true;
    }
    return { show: t.trim(), isEpisode };
  }

  /**
   * Netflix writes dates in the account's locale (12/8/26 or 8/12/26).
   * Looks at all dates together: a first part above 12 means day first,
   * a second part above 12 means month first. Otherwise uses the fallback.
   */
  function detectDateOrder(dates, fallback) {
    for (const d of dates) {
      const m = String(d).match(/^\s*(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})\s*$/);
      if (!m) continue;
      if (m[1].length === 4) return "YMD";
      if (+m[1] > 12) return "DMY";
      if (+m[2] > 12) return "MDY";
    }
    return fallback === "DMY" ? "DMY" : "MDY";
  }

  /** Returns YYYY-MM-DD, or "" when the text is not a date. */
  function parseNetflixDate(text, order) {
    const m = String(text || "").match(/^\s*(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})\s*$/);
    if (!m) return "";
    let y, mo, d;
    if (order === "YMD" || m[1].length === 4) [y, mo, d] = [m[1], m[2], m[3]];
    else if (order === "DMY") [d, mo, y] = [m[1], m[2], m[3]];
    else [mo, d, y] = [m[1], m[2], m[3]];
    y = +y;
    if (y < 100) y += 2000;
    mo = +mo;
    d = +d;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
    return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  /** Locale's own date order, from Intl, as the tie-breaker for ambiguous dates. */
  function localeDateOrder(locale) {
    try {
      const parts = new Intl.DateTimeFormat(locale || undefined).formatToParts(new Date(2001, 10, 22));
      const seq = parts.filter((p) => p.type === "day" || p.type === "month" || p.type === "year").map((p) => p.type[0]);
      const s = seq.join("");
      return s === "dmy" ? "DMY" : s === "ymd" ? "YMD" : "MDY";
    } catch (_) {
      return "MDY";
    }
  }

  /**
   * Groups raw rows [{title, date}] (date as YYYY-MM-DD) into one entry per show or film:
   * {title, n, kind: "series" | "movie", first, last}.
   */
  // In Netflix's downloaded file an episode is "Show: Season 2: Episode name" or, for
  // shows without seasons, just "Show: Episode name".
  const SEASON_SEGMENT = /^(?:Season|Series|Limited Series|Miniseries|Mini-Series|Collection)\b/i;
  const PART_SEGMENT = /^(?:Part|Volume|Vol\.|Book|Chapter)\s+\S+$/i;

  /**
   * Shows that appear as "Name: something" with several different episode names. Three or
   * more names, or two watched within two days, mark a series; two titles far apart are
   * more likely two films of a franchise ("Name: Film One", "Name: Film Two").
   */
  function seriesPrefixes(rows) {
    const seen = new Map();
    for (const r of rows) {
      const t = String(r.title || "").replace(/\s+/g, " ").trim();
      const at = t.indexOf(": ");
      if (at <= 0) continue;
      const k = norm(t.slice(0, at));
      if (!k) continue;
      if (!seen.has(k)) seen.set(k, { titles: new Set(), dates: [] });
      const s = seen.get(k);
      s.titles.add(norm(t));
      if (r.date) s.dates.push(r.date);
    }
    const out = new Set();
    for (const [k, s] of seen) {
      if (s.titles.size >= 3) out.add(k);
      else if (s.titles.size === 2) {
        const d = s.dates.map((x) => Date.parse(x)).filter(Number.isFinite).sort((a, b) => a - b);
        if (d.length >= 2 && d[d.length - 1] - d[0] <= 2 * DAY_MS) out.add(k);
      }
    }
    return out;
  }

  /** Show name for one history row, using the file-wide series prefixes. */
  function showOf(title, prefixes) {
    // the format from Netflix's web page puts episode names in quotes
    if (EPISODE_SUFFIX.test(String(title || "").trim())) return parseHistoryTitle(title);
    const t = String(title || "").replace(/\s+/g, " ").trim();
    if (/^:/.test(t)) return { show: "", isEpisode: false }; // Netflix sometimes leaves the show name out
    const parts = t.split(": ");
    const upTo = (i) => ({ show: parts.slice(0, i).join(": "), isEpisode: true });
    // "Season 2" always marks an episode, and keeps a show name that has its own colon
    for (let i = 1; i < parts.length; i++) if (SEASON_SEGMENT.test(parts[i])) return upTo(i);
    // many different "Name: ..." lines are episodes of Name ("Stranger Things: Stranger Things 4: ...")
    if (parts.length > 1 && prefixes.has(norm(parts[0]))) return upTo(1);
    // "Part 2" only when an episode name follows, since "Film: Part 1" is usually a film
    for (let i = 1; i < parts.length - 1; i++) if (PART_SEGMENT.test(parts[i])) return upTo(i);
    // a single watched episode: "Show: Episode 1"
    if (parts.length > 1 && /^Episode\s+\d+$/i.test(parts[parts.length - 1])) return upTo(parts.length - 1);
    return { show: t, isEpisode: false };
  }

  function aggregateHistory(rows) {
    const byKey = new Map();
    const prefixes = seriesPrefixes(rows || []);
    for (const r of rows || []) {
      const { show, isEpisode } = showOf(r.title, prefixes);
      if (!show) continue;
      const k = norm(show);
      if (!k) continue;
      let a = byKey.get(k);
      if (!a) {
        a = { title: show, n: 0, episodes: 0, first: r.date || "", last: r.date || "" };
        byKey.set(k, a);
      }
      a.n += 1;
      if (isEpisode) a.episodes += 1;
      if (r.date && (!a.first || r.date < a.first)) a.first = r.date;
      if (r.date && (!a.last || r.date > a.last)) a.last = r.date;
    }
    return [...byKey.values()]
      .map((a) => ({ title: a.title, n: a.n, kind: a.episodes > 0 ? "series" : "movie", first: a.first, last: a.last }))
      .sort((x, y) => y.n - x.n || x.title.localeCompare(y.title));
  }

  /** Minimal RFC 4180 CSV parser (Netflix's "Download all" file). */
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const s = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') {
          field += '"';
          i++;
        } else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") {
        row.push(field);
        field = "";
      } else if (c === "\n" || c === "\r") {
        if (c === "\r" && s[i + 1] === "\n") i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else field += c;
    }
    if (field !== "" || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ""));
  }

  /** Reads Netflix's ViewingActivity CSV (columns Title, Date) into [{title, date}]. */
  function historyFromCsv(text, localeOrder) {
    const rows = parseCsv(text);
    if (!rows.length) return [];
    const header = rows[0].map((h) => norm(h));
    const ti = header.indexOf("title");
    const di = header.indexOf("date");
    if (ti < 0 || di < 0) throw new Error('The file needs "Title" and "Date" columns (Netflix\'s "Download all" file).');
    const body = rows.slice(1).filter((r) => r[ti]);
    const order = detectDateOrder(body.map((r) => r[di]), localeOrder);
    return body.map((r) => ({ title: r[ti], date: parseNetflixDate(r[di], order) }));
  }

  // ---------- taste ----------

  /**
   * How much one title says about a profile's taste. Long binges count most, a single
   * sampled episode barely counts, thumbs ratings override, recent viewing counts a bit more.
   * rating: 2 (loved), 1 (liked), -1 (disliked), 0/undefined (not rated).
   */
  function engagementWeight(item, today) {
    let w;
    if (item.kind === "series") w = item.n <= 1 ? 0.15 : item.n <= 3 ? 0.35 : Math.min(1, 0.5 + item.n / 40);
    else w = item.n > 1 ? 0.8 : 0.6;
    if (item.rating === 2) w = Math.max(w, 1) * 1.3;
    else if (item.rating === 1) w = Math.max(w, 0.7);
    else if (item.rating === -1) return -0.8;
    const now = today ? new Date(today).getTime() : Date.now();
    const last = item.last ? new Date(item.last).getTime() : NaN;
    if (Number.isFinite(last)) {
      const age = (now - last) / DAY_MS;
      w *= age < 365 ? 1.3 : age < 3 * 365 ? 1 : 0.8;
    }
    return Math.round(w * 1000) / 1000;
  }

  function scaleMap(m) {
    const entries = Object.entries(m).filter(([, v]) => v > 0);
    const top = entries.reduce((a, [, v]) => Math.max(a, v), 0) || 1;
    return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round((v / top) * 1000) / 1000]));
  }

  /** items: [{weight, genres[], languages[], kind, n}] -> {genres, languages, kinds} scaled 0..1. */
  function buildTaste(items) {
    const genres = {};
    const languages = {};
    const kinds = {};
    const moods = {};
    for (const it of items) {
      const w = it.weight || 0;
      for (const m of it.moods || []) moods[m] = (moods[m] || 0) + w;
      for (const g of it.genres || []) genres[g] = (genres[g] || 0) + w;
      (it.languages || []).slice(0, 2).forEach((l, i) => {
        languages[l] = (languages[l] || 0) + (i === 0 ? w : w * 0.2);
      });
      if (w > 0 && it.kind) kinds[it.kind] = (kinds[it.kind] || 0) + (it.kind === "series" ? Math.max(1, it.n || 1) * 0.75 : 2);
    }
    return { genres: scaleMap(genres), languages: scaleMap(languages), kinds: scaleMap(kinds), moods: scaleMap(moods) };
  }

  /** 0..1: how close a title's genres and language are to a taste profile. */
  function affinity(taste, d) {
    if (!taste) return 0;
    const g = d.genres || [];
    const gs = g.length ? g.reduce((a, x) => a + ((taste.genres && taste.genres[x]) || 0), 0) / g.length : 0;
    const langs = d.languages || [];
    const ls = langs.length ? Math.max(...langs.map((l) => (taste.languages && taste.languages[l]) || 0)) : 0;
    const ks = d.kind && taste.kinds ? taste.kinds[d.kind] || 0 : 0.5;
    // the moods of what you watch (emotional, mind-bending...) say more than broad genres,
    // so they take a share of the score when both the title and the profile have them
    const tm = taste.moods && Object.keys(taste.moods).length ? taste.moods : null;
    if (tm && Array.isArray(d.moods)) {
      const ms = d.moods.length ? Math.max(...d.moods.map((m) => tm[m] || 0)) : 0;
      return Math.max(0, Math.min(1, 0.4 * gs + 0.25 * ls + 0.1 * ks + 0.25 * ms));
    }
    return Math.max(0, Math.min(1, 0.6 * gs + 0.3 * ls + 0.1 * ks));
  }

  /**
   * Turns TMDB "recommendations" lists into ranked picks.
   * sources: [{key, title, weight, n}] (the profile's favourites, best first)
   * lists:   {sourceKey: [candidateKey, ...]} in TMDB's order (page 1 then page 2)
   * available: Set of keys streaming on the chosen services in the region; watched: Set of keys
   */
  function scoreRecommendations(sources, lists, available, watched, limit) {
    const scores = new Map();
    for (const src of sources) {
      if (!(src.weight > 0)) continue;
      const list = lists[src.key] || [];
      const srcW = src.weight * (src.n <= 1 ? 0.5 : 1); // one-off films pull less than binged series
      list.forEach((cand, rank) => {
        if (!available.has(cand) || watched.has(cand) || cand === src.key) return;
        const s = srcW / (1 + rank / 8);
        const cur = scores.get(cand) || { key: cand, score: 0, because: [] };
        cur.score += s;
        cur.because.push([s, src.title]);
        scores.set(cand, cur);
      });
    }
    const ranked = [...scores.values()].sort((a, b) => b.score - a.score).slice(0, limit || 150);
    const best = ranked.length ? ranked[0].score : 1;
    return ranked.map((r) => ({
      key: r.key,
      score: Math.round((r.score / best) * 1000) / 1000,
      because: r.because.sort((a, b) => b[0] - a[0]).map((b) => b[1]).filter((t, i, arr) => arr.indexOf(t) === i).slice(0, 2)
    }));
  }

  /**
   * How well a title fits a profile, as a percentage with a reason.
   * Recommended titles score 60..100 (reason: the favourites behind it);
   * anything else is judged on genre and language taste and tops out at 65.
   */
  function personalMatch(profile, d, key) {
    const rec = key && profile.recIndex ? profile.recIndex[key] : null;
    if (rec) return { rec: true, pct: Math.round(60 + 40 * Math.sqrt(rec.score)), why: rec.because.join(" and ") };
    return { rec: false, pct: Math.round(65 * affinity(profile.taste, d)), why: "" };
  }

  /**
   * Sort score for the picks list. ratingsWeight 0..100 comes from the "My taste / Ratings"
   * slider. Picks from the profile's own favourites halve the ratings' say, and low ratings
   * only cost extra once the slider leans towards ratings.
   */
  function rankScore(match, rating, isRec, ratingsWeight) {
    const r = rating == null || !Number.isFinite(rating) ? 6 : rating;
    const sw = Math.max(0, Math.min(100, ratingsWeight == null ? 25 : ratingsWeight)) / 100;
    const w = sw * (isRec ? 0.5 : 1);
    const lean = Math.max(0, sw - 0.5);
    return ((1 - w) * match + w * (r / 10)) * (r < 6.5 ? 1 - lean * 0.6 : 1);
  }

  // ---------- episode ratings ----------

  /**
   * Fills episodes that have no IMDb rating with TMDB's viewer rating. With shift (the
   * default) it is moved by the show's typical IMDb-minus-TMDB gap (median over episodes
   * that have both; needs 5+); with {shift: false} TMDB's number is shown unchanged.
   * seasons: [{season, episodes:[{ep, rating}]}]; tmdb: {"season:ep": voteAverage}
   * Mutates and returns seasons; filled episodes get src: "tmdb".
   */
  function fillEpisodeGaps(seasons, tmdb, options) {
    const useShift = !options || options.shift !== false;
    const gaps = [];
    for (const s of seasons)
      for (const e of s.episodes) {
        const v = tmdb[s.season + ":" + e.ep];
        if (e.rating != null && v != null) gaps.push(e.rating - v);
      }
    gaps.sort((a, b) => a - b);
    const shift = useShift && gaps.length >= 5 ? gaps[Math.floor(gaps.length / 2)] : 0;
    for (const s of seasons)
      for (const e of s.episodes) {
        const v = tmdb[s.season + ":" + e.ep];
        if (e.rating == null && v != null) {
          e.rating = Math.min(10, Math.max(1, Math.round((v + shift) * 10) / 10));
          e.src = "tmdb";
        }
      }
    return seasons;
  }

  function average(xs) {
    const v = xs.filter((x) => x != null && Number.isFinite(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  // ---------- moods ----------

  // A mood matches a title by Netflix's own mood tags ("This show is: Witty") or by genre.
  /*
   * Moods come from TMDB keywords (what TMDB's own contributors tag a title with) plus a
   * few genre searches, each with genres that rule a title out. The catalogue download
   * asks TMDB which titles on the chosen services match each search, so a title is "Mind-bending" because
   * it is tagged "plot twist" or "time loop", not because one of its genres is Fantasy.
   * Ids are TMDB keyword and genre ids. Genres: 16 Animation, 18 Drama, 27 Horror,
   * 28 Action, 35 Comedy, 53 Thriller, 80 Crime, 99 Documentary, 9648 Mystery,
   * 10749 Romance, 10751 Family, 10752 War, 10762 Kids, 10764 Reality, 10767 Talk,
   * 10768 War & Politics.
   */
  const MOOD_LIST = [
    {
      name: "Light and funny",
      keywords: [383896, 288816, 279521, 193171, 210605, 9755, 8201],
      queries: [
        { type: "movie", with_genres: "35", without_genres: "27|53|80|18|10752" },
        { type: "tv", with_genres: "35", without_genres: "80|9648|99|10768" },
        { keywords: true, without_genres: "27|53|80" }
      ],
      fallback: { any: ["Comedy"], none: ["Horror", "Thriller", "Crime", "Drama", "War"] }
    },
    {
      name: "Romantic",
      keywords: [9840, 389245, 157303, 128, 3691, 282984],
      queries: [
        { type: "movie", with_genres: "10749", without_genres: "27" },
        { keywords: true, without_genres: "27|99" }
      ],
      fallback: { any: ["Romance"], none: ["Horror"] }
    },
    {
      name: "Tense and gripping",
      keywords: [288394, 10410, 10714, 10349, 12565, 10051, 9748, 12570],
      queries: [
        { type: "movie", with_genres: "53|80|9648", without_genres: "35|16|10751|10749" },
        { type: "tv", with_genres: "80|9648", without_genres: "35|16|10751|10762" },
        { keywords: true, without_genres: "35|16|10751|10762" }
      ],
      fallback: { any: ["Thriller", "Crime", "Mystery"], none: ["Comedy", "Animation", "Family", "Romance"] }
    },
    {
      name: "Emotional",
      keywords: [156924, 365954, 9872, 10235, 293016, 319357, 167696, 278730, 697, 210540, 281585],
      queries: [
        { keywords: true, without_genres: "27|28|10751|10762|10764|10767" },
        // pure dramas: no action, crime, thriller, comedy or fantasy alongside
        { type: "movie", with_genres: "18", without_genres: "28|12|14|16|27|35|53|80|878|9648|10751|10752" },
        { type: "tv", with_genres: "18", without_genres: "10759|10765|16|35|80|9648|10762|10768|10751" }
      ],
      fallback: { any: ["Drama"], none: ["Horror", "Action", "Comedy", "Family"] }
    },
    {
      name: "Mind-bending",
      keywords: [275311, 4379, 33465, 10854, 12565, 157171, 362567, 212737, 231173, 374835, 175629, 4565],
      queries: [
        { type: "movie", keywords: true, without_genres: "16|10751|35" },
        { type: "tv", keywords: true, without_genres: "10751|10762|35" }
      ],
      fallback: { any: ["Sci-Fi"], none: ["Animation", "Family", "Comedy"] }
    },
    {
      name: "Real stories",
      keywords: [9672, 5565, 33722, 328926, 360939, 6165, 14641, 387501, 388501, 389980],
      queries: [{ with_genres: "99" }, { keywords: true }],
      fallback: { any: ["Documentary", "Biography"], none: [] }
    },
    {
      name: "Comfort watch",
      keywords: [193171, 383896, 319357, 326774, 9914, 248927, 288816, 279521, 210605, 167696],
      queries: [{ keywords: true, without_genres: "27|53|80|10752|10768|9648" }],
      fallback: { any: ["Comedy", "Family"], none: ["Horror", "Thriller", "Crime", "War"] }
    }
  ];
  const MOOD_NAMES = MOOD_LIST.map((m) => m.name);
  const MOODS = Object.fromEntries(MOOD_LIST.map((m) => [m.name, m]));

  /** TMDB discover searches for every mood: [{mood, type, params}], one per title type. */
  function moodQueries() {
    const out = [];
    MOOD_LIST.forEach((m, mood) => {
      for (const q of m.queries)
        for (const type of q.type ? [q.type] : ["movie", "tv"]) {
          const params = {};
          if (q.keywords) params.with_keywords = m.keywords.join("|");
          if (q.with_genres) params.with_genres = q.with_genres;
          if (q.without_genres) params.without_genres = q.without_genres;
          out.push({ mood, type, params });
        }
    });
    return out;
  }

  /** Moods for a title from its own TMDB keyword ids (used for a profile's favourites). */
  function moodsFromKeywords(ids) {
    const set = new Set(ids || []);
    return MOOD_NAMES.filter((name) => MOODS[name].keywords.some((k) => set.has(k)));
  }

  /**
   * d.moods (from the catalogue) decides when known. Without it (search results), the
   * genres decide, with the genres that rule a mood out.
   */
  function moodMatches(mood, d) {
    const m = MOODS[mood];
    if (!m) return true;
    if (Array.isArray(d.moods)) return d.moods.includes(mood);
    const g = d.genres || [];
    return g.some((x) => m.fallback.any.includes(x)) && !g.some((x) => m.fallback.none.includes(x));
  }

  // ---------- more ratings (links only; nothing is fetched from these sites) ----------

  const EAST_ASIAN = new Set(["ko", "zh", "cn", "ja", "th", "tl"]);
  const INDIAN = new Set(["hi", "ta", "te", "ml", "kn", "bn", "mr", "pa", "gu", "or", "ur", "as"]);
  const LANGUAGE_CODES = { korean: "ko", mandarin: "zh", chinese: "zh", cantonese: "cn", japanese: "ja", thai: "th", hindi: "hi", tamil: "ta", telugu: "te", malayalam: "ml", kannada: "kn", bengali: "bn", marathi: "mr", punjabi: "pa", gujarati: "gu", urdu: "ur" };

  /** Two-letter code for an original language given as a code ("ko") or an English name ("Korean"). */
  function languageCode(lang) {
    const s = String(lang || "").trim().toLowerCase();
    if (/^[a-z]{2}$/.test(s)) return s;
    return LANGUAGE_CODES[s] || "";
  }

  /**
   * Search links to the rating sites people use for a title's region.
   * d: {title, originalTitle, language (code or name), kind: "series" | "movie", year}
   * Returns [{site, url}].
   */
  function ratingLinks(d) {
    const title = String((d && d.title) || "").trim();
    if (!title) return [];
    const original = String((d && d.originalTitle) || "").trim() || title;
    const code = languageCode(d.language);
    const q = encodeURIComponent;
    const links = [];
    if (EAST_ASIAN.has(code)) links.push({ site: "MyDramaList", url: "https://mydramalist.com/search?q=" + q(title) });
    if (code === "ko") {
      const word = d.kind === "series" ? "\uB4DC\uB77C\uB9C8" : "\uC601\uD654"; // "drama" or "film" in Korean
      links.push({ site: "Naver", url: "https://search.naver.com/search.naver?query=" + q(original + " " + word) });
      links.push({ site: "Watcha Pedia", url: "https://pedia.watcha.com/en-US/search?query=" + q(original) });
    }
    if (INDIAN.has(code)) links.push({ site: "MocTale", url: "https://duckduckgo.com/?q=" + q(title + (d.year ? " " + d.year : "") + " site:moctale.in") });
    if (d.kind !== "series") links.push({ site: "Letterboxd", url: "https://letterboxd.com/search/films/" + q(title) + "/" });
    return links;
  }

  // ---------- small helpers ----------

  const isImdbId = (s) => /^tt\d{5,10}$/.test(String(s || ""));

  /**
   * Whether an OMDb year ("2008", "2017-2020", "2019-") fits the year a title is listed with.
   * Here that is TMDB's year: a film's release or a show's first episode, never a later
   * season's. So the year OMDb starts with must be within a year of it, for films and shows
   * alike: a show still running since 2018 is not a new show of the same name from 2026.
   * An unknown year on either side fits, since there is nothing to compare.
   */
  function yearFits(omdbYear, year) {
    const y = parseInt(year, 10);
    const m = String(omdbYear || "").match(/\d{4}/);
    if (!y || !m) return true;
    return Math.abs(+m[0] - y) <= 1;
  }

  /**
   * The years a Year filter choice lets through, as [from, to] (inclusive), or null for any year.
   * choice: "" (any), "recent:N" (the last N years, this one included), "decade:1990", or
   * "custom" with from and to (either may be empty for an open end; swapped if reversed).
   */
  function yearBounds(choice, from, to, thisYear) {
    const c = String(choice || "");
    let m;
    if ((m = c.match(/^recent:(\d+)$/))) return [thisYear - Math.max(1, +m[1]) + 1, thisYear];
    if ((m = c.match(/^decade:(\d{4})$/))) return [+m[1], +m[1] + 9];
    if (c !== "custom") return null;
    let lo = parseInt(from, 10) || 0;
    let hi = parseInt(to, 10) || 0;
    if (!lo && !hi) return null;
    if (lo && hi && lo > hi) [lo, hi] = [hi, lo];
    return [lo || -Infinity, hi || Infinity];
  }

  /** Whether a title's year falls in yearBounds' range; a title with no year only passes "any year". */
  function yearIn(year, bounds) {
    if (!bounds) return true;
    const y = parseInt(year, 10);
    return !!y && y >= bounds[0] && y <= bounds[1];
  }
  const num = (s) => {
    const n = parseFloat(String(s == null ? "" : s).replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const fmtVotes = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : String(v));

  return {
    DAY_MS,
    norm,
    canonicalGenres,
    languageName,
    splitList,
    parseHistoryTitle,
    detectDateOrder,
    parseNetflixDate,
    localeDateOrder,
    aggregateHistory,
    parseCsv,
    historyFromCsv,
    engagementWeight,
    buildTaste,
    affinity,
    scoreRecommendations,
    personalMatch,
    rankScore,
    fillEpisodeGaps,
    average,
    MOODS,
    MOOD_NAMES,
    moodQueries,
    moodsFromKeywords,
    moodMatches,
    languageCode,
    ratingLinks,
    isImdbId,
    yearFits,
    yearBounds,
    yearIn,
    num,
    fmtVotes
  };
});
