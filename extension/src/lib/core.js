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
    if (!code) return "";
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
  function aggregateHistory(rows) {
    const byKey = new Map();
    for (const r of rows || []) {
      const { show, isEpisode } = parseHistoryTitle(r.title);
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
    for (const it of items) {
      const w = it.weight || 0;
      for (const g of it.genres || []) genres[g] = (genres[g] || 0) + w;
      (it.languages || []).slice(0, 2).forEach((l, i) => {
        languages[l] = (languages[l] || 0) + (i === 0 ? w : w * 0.2);
      });
      if (w > 0 && it.kind) kinds[it.kind] = (kinds[it.kind] || 0) + (it.kind === "series" ? Math.max(1, it.n || 1) * 0.75 : 2);
    }
    return { genres: scaleMap(genres), languages: scaleMap(languages), kinds: scaleMap(kinds) };
  }

  /** 0..1: how close a title's genres and language are to a taste profile. */
  function affinity(taste, d) {
    if (!taste) return 0;
    const g = d.genres || [];
    const gs = g.length ? g.reduce((a, x) => a + ((taste.genres && taste.genres[x]) || 0), 0) / g.length : 0;
    const langs = d.languages || [];
    const ls = langs.length ? Math.max(...langs.map((l) => (taste.languages && taste.languages[l]) || 0)) : 0;
    const ks = d.kind && taste.kinds ? taste.kinds[d.kind] || 0 : 0.5;
    return Math.max(0, Math.min(1, 0.6 * gs + 0.3 * ls + 0.1 * ks));
  }

  /**
   * Turns TMDB "recommendations" lists into ranked picks.
   * sources: [{key, title, weight, n}] (the profile's favourites, best first)
   * lists:   {sourceKey: [candidateKey, ...]} in TMDB's order (page 1 then page 2)
   * available: Set of keys streaming on Netflix in the region; watched: Set of keys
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
  const MOODS = {
    "Light and funny": { genres: ["Comedy", "Animation", "Family"], tags: ["witty", "goofy", "feel good", "quirky", "irreverent", "lighthearted", "silly", "zany"] },
    "Romantic": { genres: ["Romance"], tags: ["romantic", "heartfelt", "sentimental", "swoonworthy"] },
    "Tense and gripping": { genres: ["Thriller", "Crime", "Mystery", "Horror", "Action"], tags: ["suspenseful", "exciting", "scary", "dark", "gritty", "chilling", "thrilling", "ominous"] },
    "Emotional": { genres: ["Drama", "Romance"], tags: ["emotional", "heartfelt", "sentimental", "inspiring", "moving"] },
    "Mind-bending": { genres: ["Sci-Fi", "Mystery", "Fantasy"], tags: ["mind bending", "imaginative", "cerebral", "offbeat"] },
    "Real stories": { genres: ["Documentary", "Biography", "History", "Reality"], tags: ["inspiring", "provocative", "investigative", "biographical"] },
    "Comfort watch": { genres: ["Comedy", "Family", "Reality", "Romance"], tags: ["feel good", "heartfelt", "lighthearted", "cozy"] }
  };

  function moodMatches(mood, d) {
    const m = MOODS[mood];
    if (!m) return true;
    const tags = (d.nfMoods || []).map(norm);
    if (tags.some((t) => m.tags.includes(t))) return true;
    return (d.genres || []).some((g) => m.genres.includes(g));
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
    moodMatches,
    languageCode,
    ratingLinks,
    isImdbId,
    num,
    fmtVotes
  };
});
