/*
 * Title lookups with caching: IMDb / Rotten Tomatoes / Metacritic scores (OMDb), episode
 * ratings, TMDB details and the IMDb id for a TMDB title. Used by the Couchwise page.
 */
(function (root) {
  "use strict";

  const C = root.RLCore;
  const A = root.RLApi;
  const RATING_TTL = 14 * C.DAY_MS;
  const MISS_TTL = 5 * C.DAY_MS;

  function shapeOmdb(j) {
    const rt = (j.Ratings || []).find((x) => x.Source === "Rotten Tomatoes");
    return {
      found: true,
      imdbID: j.imdbID,
      title: j.Title,
      year: j.Year,
      kind: j.Type === "series" ? "series" : "movie",
      imdb: C.num(j.imdbRating),
      votes: C.num(j.imdbVotes),
      rt: rt ? C.num(rt.Value) : null,
      metacritic: C.num(j.Metascore),
      genres: C.canonicalGenres(C.splitList(j.Genre)),
      languages: C.splitList(j.Language),
      awards: j.Awards && j.Awards !== "N/A" ? j.Awards : "",
      seasons: C.num(j.totalSeasons)
    };
  }

  /** Scores for a title by IMDb id, or by name (exact title matches only). */
  async function lookup({ title, year, kind, imdbID }) {
    if (imdbID && !C.isImdbId(imdbID)) return { found: false };
    if (!imdbID && !C.norm(title)) return { found: false };
    const k = "omdb:" + (imdbID || C.norm(title) + "|" + (year || "") + "|" + (kind || ""));
    const hit = await A.cacheGet(k);
    // older versions could cache a same-named title from another year; look those up again
    if (hit !== undefined && !(hit.found && !imdbID && !C.yearFits(hit.year, year, kind))) return hit;

    let j = null;
    if (imdbID) j = await A.omdb({ i: imdbID });
    else {
      const type = kind === "series" || kind === "movie" ? kind : "";
      // a same-named title from another year is a different title: never show its scores
      const fits = (x) => x && C.yearFits(x.Year, year, kind);
      j = await A.omdb({ t: title, type, y: kind === "movie" ? year : "" });
      if (!j && year && kind === "movie") j = await A.omdb({ t: title, type });
      if (!fits(j)) j = null;
      if (!j) {
        const s = await A.omdb({ s: title, type });
        // only an exact title counts; a near miss would show another title's ratings
        const best = ((s && s.Search) || []).find((h) => C.norm(h.Title) === C.norm(title) && fits(h));
        if (best && C.isImdbId(best.imdbID)) j = await A.omdb({ i: best.imdbID });
        if (!fits(j)) j = null;
      }
    }
    const value = j ? shapeOmdb(j) : { found: false };
    await A.cacheSet(k, value, value.found ? RATING_TTL : MISS_TTL);
    if (value.found && !imdbID) await A.cacheSet("omdb:" + value.imdbID, value, RATING_TTL);
    return value;
  }

  /**
   * IMDb rating of every episode. With a TMDB key, episodes IMDb has no rating for show
   * TMDB's own viewer rating, unchanged and marked src: "tmdb".
   */
  async function episodes({ imdbID, seasons }) {
    if (!C.isImdbId(imdbID)) return { seasons: [] };
    const k = "episodes:" + imdbID;
    const hit = await A.cacheGet(k);
    if (hit !== undefined) return hit;
    const n = Math.max(1, Math.min(Number(seasons) || 1, 40));
    const out = [];
    for (let s = 1; s <= n; s++) {
      const j = await A.omdb({ i: imdbID, Season: s });
      if (!j || !Array.isArray(j.Episodes)) continue;
      out.push({
        season: s,
        episodes: j.Episodes.map((e) => ({ ep: C.num(e.Episode), title: e.Title || "", rating: C.num(e.imdbRating) })).filter((e) => e.ep != null)
      });
    }
    const settings = await A.getSettings();
    if (settings.tmdbKey && out.some((s) => s.episodes.some((e) => e.rating == null))) {
      try {
        const f = await A.tmdb("/find/" + imdbID, { external_source: "imdb_id" }, settings);
        const show = f && (f.tv_results || [])[0];
        if (show) {
          const tm = {};
          for (const s of out) {
            if (!s.episodes.some((e) => e.rating == null)) continue;
            const d = await A.tmdb(`/tv/${show.id}/season/${s.season}`, {}, settings);
            for (const e of (d && d.episodes) || []) if (e.vote_count >= 3 && e.vote_average > 0) tm[s.season + ":" + e.episode_number] = e.vote_average;
          }
          C.fillEpisodeGaps(out, tm, { shift: false });
        }
      } catch (_) {
        // keep the IMDb ratings
      }
    }
    const value = { seasons: out };
    await A.cacheSet(k, value, RATING_TTL);
    return value;
  }

  /** TMDB details for a catalogue key such as "tv:1396": overview, tags, review count, IMDb id. */
  async function details({ key }) {
    const m = /^(tv|movie):(\d+)$/.exec(String(key || ""));
    if (!m) return null;
    const k = "details:" + key;
    const hit = await A.cacheGet(k);
    if (hit !== undefined) return hit;
    const d = await A.tmdb(`/${m[1]}/${m[2]}`, { append_to_response: "keywords,external_ids,reviews" });
    let value = null;
    if (d) {
      const kw = (d.keywords && (d.keywords.results || d.keywords.keywords)) || [];
      const imdbID = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || "";
      value = {
        key,
        type: m[1],
        id: Number(m[2]),
        title: d.name || d.title || "",
        originalTitle: d.original_name || d.original_title || "",
        originalLanguage: d.original_language || "",
        year: (d.first_air_date || d.release_date || "").slice(0, 4),
        genres: C.canonicalGenres((Array.isArray(d.genres) ? d.genres : []).map((g) => g && g.name).filter(Boolean)),
        overview: d.overview || "",
        poster: /^\/[\w.-]+$/.test(d.poster_path || "") ? d.poster_path : "",
        keywords: kw.map((x) => x.name).filter(Boolean).slice(0, 12),
        reviewCount: (d.reviews && d.reviews.total_results) || 0,
        imdbID: C.isImdbId(imdbID) ? imdbID : null,
        seasons: m[1] === "tv" ? d.number_of_seasons || null : null
      };
    }
    await A.cacheSet(k, value, RATING_TTL);
    return value;
  }

  /** IMDb id for a catalogue key, from TMDB (cheaper than full details). */
  async function imdbIdFor({ key }) {
    const m = /^(tv|movie):(\d+)$/.exec(String(key || ""));
    if (!m) return null;
    const k = "ids:" + key;
    const hit = await A.cacheGet(k);
    if (hit !== undefined) return hit;
    const d = await A.tmdb(`/${m[1]}/${m[2]}/external_ids`);
    const value = d && C.isImdbId(d.imdb_id) ? d.imdb_id : null;
    await A.cacheSet(k, value, 60 * C.DAY_MS);
    return value;
  }

  /** Scores for a catalogue key: TMDB gives the IMDb id, OMDb the scores. */
  async function scoresFor(key) {
    const imdbID = await imdbIdFor({ key });
    if (!imdbID) return { found: false };
    return lookup({ imdbID });
  }

  /**
   * Scores already looked up and still cached, for many catalogue keys in two storage reads,
   * so the page can sort by them from the start: Map key -> {imdb, rt}.
   */
  async function cachedScores(keys) {
    const ids = await A.cacheGetMany(keys.map((k) => "ids:" + k));
    const imdbOf = new Map();
    for (const k of keys) if (("ids:" + k) in ids) imdbOf.set(k, ids["ids:" + k]);
    const found = await A.cacheGetMany([...new Set([...imdbOf.values()].filter(Boolean))].map((id) => "omdb:" + id));
    const out = new Map();
    for (const [k, id] of imdbOf) {
      if (!id) out.set(k, { imdb: null, rt: null });
      else if ("omdb:" + id in found) {
        const v = found["omdb:" + id];
        out.set(k, v && v.found ? { imdb: v.imdb, rt: v.rt } : { imdb: null, rt: null });
      }
    }
    return out;
  }

  root.RLLookups = { lookup, episodes, details, imdbIdFor, scoresFor, cachedScores };
})(typeof self !== "undefined" ? self : globalThis);
