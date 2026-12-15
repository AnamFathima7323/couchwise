/*
 * Builds the catalogue of what streams on the chosen services in a region and turns an imported viewing history into a
 * taste profile with personal picks. Runs on the settings page, which stays open while
 * it works (a background worker could be stopped half way).
 */
(function (root) {
  "use strict";

  const C = root.RLCore;
  const A = root.RLApi;
  const CATALOGUE_TTL = 3 * C.DAY_MS;
  const NETFLIX = 8; // TMDB's id for Netflix
  const DEFAULT_SERVICES = [NETFLIX];
  const MAX_PAGES = 500; // TMDB serves at most 500 pages per query
  const SOURCES = 40; // favourites used to find recommendations
  const PICKS = 150;
  const MOOD_PAGES = 100; // up to 2,000 matches per mood search
  // TMDB's popularity order shifts between pages, so paging through it skips and repeats
  // titles (on one test it lost 8 of 3,172 shows). Release-date order is stable; each
  // title still keeps its popularity for sorting on the page.
  const STABLE_ORDER = { tv: "first_air_date.desc", movie: "primary_release_date.desc" };
  const CATALOGUE_VERSION = 3; // 2: items carry moods; 3: items carry the services they stream on (item.s)

  const noop = () => {};

  async function genreNames(settings) {
    const [tv, mv] = await Promise.all([A.tmdb("/genre/tv/list", {}, settings), A.tmdb("/genre/movie/list", {}, settings)]);
    const map = {};
    for (const g of [...((tv && tv.genres) || []), ...((mv && mv.genres) || [])]) map[g.id] = g.name;
    return map;
  }

  function compactItem(type, r, gmap) {
    return {
      k: type + ":" + r.id,
      t: r.name || r.title || "",
      o: r.original_name || r.original_title || "",
      y: (r.first_air_date || r.release_date || "").slice(0, 4),
      l: r.original_language || "",
      g: C.canonicalGenres((r.genre_ids || []).map((id) => gmap[id]).filter(Boolean)),
      v: typeof r.vote_average === "number" ? Math.round(r.vote_average * 10) / 10 : null,
      c: r.vote_count || 0,
      p: Math.round((r.popularity || 0) * 10) / 10,
      i: /^\/[\w.-]+$/.test(r.poster_path || "") ? r.poster_path : ""
    };
  }

  /**
   * Runs fn while holding a lock shared by every extension page, so the settings page and
   * the Couchwise page never download the catalogue at the same time.
   */
  function withCatalogueLock(fn) {
    if (root.navigator && navigator.locks) return navigator.locks.request("rl-catalogue", fn);
    return fn();
  }

  /** The streaming services (TMDB provider ids) the user chose, sorted; Netflix if none. */
  function servicesOf(settings) {
    const ids = settings && Array.isArray(settings.services) ? settings.services.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    return ids.length ? [...new Set(ids)].sort((a, b) => a - b) : DEFAULT_SERVICES.slice();
  }

  const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

  // Services that would add little or nothing to a list of subscription titles. TMDB's ids
  // are the same in every country. They are not removed, only listed under "Show all".
  const STORES = new Set([2, 3, 7, 10, 20, 35, 68, 130, 192, 2784]); // Apple TV Store, Google Play Movies, Fandango at Home, Amazon Video, maxdome Store, Rakuten TV, Microsoft Store, Sky Store, YouTube, JustWatch TV Store
  const FREE_CHANNELS = new Set([235, 332, 638, 2285, 2785, 2791]); // YouTube Free, Fandango at Home Free, Public Domain Movies, JustWatch TV Free / Plus / Beta
  const PLAN_COPIES = new Set([175]); // Netflix Kids: the main plan has the same titles
  const MIN_TITLES = 50; // fewer subscription titles than this in the country: too small to list first
  const COUNTED = 40; // only the first services in TMDB's order are counted (two requests each)

  /** Why a service is listed under "Show all": "store", "free", "copy", "small", or "" if it is not. */
  function serviceHidden(s) {
    if (STORES.has(s.id) || /\bstore\b/i.test(s.name)) return "store";
    if (FREE_CHANNELS.has(s.id)) return "free";
    if (PLAN_COPIES.has(s.id) || /\bwith ads$/i.test(s.name)) return "copy";
    if (Number.isFinite(s.count) && s.count < MIN_TITLES) return "small";
    return "";
  }

  /** TMDB's streaming services for a region, in its order there: [{id, name, logo}]. Kept a week. */
  async function serviceNames(settings, region) {
    const key = "providers:" + region;
    const cached = await A.cacheGet(key);
    if (cached && cached.length) return cached;
    const [tv, mv] = await Promise.all(["tv", "movie"].map((type) => A.tmdb("/watch/providers/" + type, { watch_region: region }, settings)));
    const byId = new Map();
    for (const p of [...((tv && tv.results) || []), ...((mv && mv.results) || [])]) {
      if (!p || !Number.isInteger(p.provider_id) || !p.provider_name) continue;
      const pr = p.display_priorities && Number.isFinite(p.display_priorities[region]) ? p.display_priorities[region] : Number.isFinite(p.display_priority) ? p.display_priority : 999;
      const old = byId.get(p.provider_id);
      if (!old || pr < old.priority) byId.set(p.provider_id, { id: p.provider_id, name: String(p.provider_name).slice(0, 60), priority: pr, logo: /^\/[\w.-]+$/.test(p.logo_path || "") ? p.logo_path : "" });
    }
    const list = [...byId.values()].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name)).map(({ id, name, logo }) => ({ id, name, logo }));
    if (list.length) await A.cacheSet(key, list, 7 * C.DAY_MS); // an empty answer is asked again next time
    return list;
  }

  /**
   * The services for the settings page: [{id, name, logo, count, hidden}], the useful ones
   * first in TMDB's order for the region, then the hidden ones. count is the number of
   * subscription titles, for the first services only. Kept a week.
   */
  async function serviceList(settings, region) {
    const key = "services:" + region;
    const cached = await A.cacheGet(key);
    if (cached && cached.length) return cached;
    const list = (await serviceNames(settings, region)).map((s) => ({ ...s }));
    // count the subscription titles of the first services that are not hidden already
    await Promise.all(
      list
        .filter((s) => !serviceHidden(s))
        .slice(0, COUNTED)
        .map(async (s) => {
          try {
            const got = await Promise.all(
              ["tv", "movie"].map((type) => A.tmdb("/discover/" + type, { watch_region: region, with_watch_providers: s.id, with_watch_monetization_types: "flatrate", page: 1 }, settings))
            );
            if (got.every((d) => d && Number.isFinite(d.total_results))) s.count = got[0].total_results + got[1].total_results;
          } catch (_) {
            // not counted: it stays in the list as it is
          }
        })
    );
    for (const s of list) s.hidden = serviceHidden(s);
    const out = [...list.filter((s) => !s.hidden), ...list.filter((s) => s.hidden)];
    if (out.length) await A.cacheSet(key, out, 7 * C.DAY_MS);
    return out;
  }

  /** A catalogue stored before services existed was Netflix only: mark it so, instead of downloading it again. */
  function upgradeCatalogue(raw) {
    if (!raw || raw.v !== 2 || !Array.isArray(raw.items)) return raw;
    return { ...raw, v: CATALOGUE_VERSION, services: [NETFLIX], names: { [NETFLIX]: "Netflix" }, items: raw.items.map((i) => ({ ...i, s: [NETFLIX] })) };
  }

  /** Everything streaming (subscription) on the chosen services in the region, from TMDB, downloaded afresh. */
  function refreshCatalogue(settings, onProgress) {
    return withCatalogueLock(() => downloadCatalogue(settings, onProgress, null));
  }

  /**
   * Downloads the catalogue. With base (a fresh catalogue for the same region), services
   * already in it are kept as they are: only newly ticked services are downloaded, and
   * unticked ones are dropped.
   */
  async function downloadCatalogue(settings, onProgress, base) {
    const progress = onProgress || noop;
    const region = settings.region || A.guessRegion();
    const services = servicesOf(settings);
    const keep = base ? services.filter((s) => base.services.includes(s)) : [];
    const add = services.filter((s) => !keep.includes(s));
    const names = {};
    for (const id of services) names[id] = (base && base.names && base.names[id]) || "";
    if (services.some((id) => !names[id])) {
      let list = [];
      try {
        list = await serviceNames(settings, region);
      } catch (_) {
        // names only; the titles still download
      }
      for (const id of services) names[id] = names[id] || (list.find((p) => p.id === id) || {}).name || (id === NETFLIX ? "Netflix" : "Service " + id);
    }
    const items = new Map();
    if (base)
      for (const it of base.items) {
        const s = (it.s || []).filter((x) => keep.includes(x));
        if (s.length) items.set(it.k, { ...it, s });
      }
    const fresh = new Set(); // titles first seen in this download: they need moods
    const gmap = add.length ? await genreNames(settings) : {};
    const found = (type, r, id) => {
      const k = type + ":" + r.id;
      const cur = items.get(k);
      if (cur) {
        if (!cur.s.includes(id)) cur.s.push(id);
        return;
      }
      const it = compactItem(type, r, gmap);
      it.s = [id];
      items.set(k, it);
      fresh.add(k);
    };
    for (const id of add)
      for (const type of ["tv", "movie"]) {
        const query = (page) =>
          A.tmdb("/discover/" + type, { watch_region: region, with_watch_providers: id, with_watch_monetization_types: "flatrate", sort_by: STABLE_ORDER[type], page }, settings);
        const first = await query(1);
        if (!first) continue;
        const pages = Math.min(first.total_pages || 1, MAX_PAGES);
        for (const r of first.results || []) found(type, r, id);
        let done = 1;
        const rest = [];
        for (let p = 2; p <= pages; p++)
          rest.push(
            query(p).then((d) => {
              for (const r of (d && d.results) || []) found(type, r, id);
              done++;
              progress(`Reading ${names[id]} (${region}): ${type === "tv" ? "shows" : "films"} page ${done} of ${pages}`);
            })
          );
        await Promise.all(rest);
      }
    for (const it of items.values()) it.s.sort((a, b) => a - b);
    if (fresh.size) await addMoods(items, fresh, region, add, settings, progress);
    const catalogue = { v: CATALOGUE_VERSION, region, services, names, at: base ? base.at : Date.now(), items: [...items.values()] };
    await chrome.storage.local.set({ catalogue });
    return catalogue;
  }

  /**
   * Marks the new titles with the moods TMDB's keyword and genre searches put them in
   * (item.m: mood indexes). One search per mood covers all the new services at once.
   */
  async function addMoods(items, fresh, region, services, settings, progress) {
    for (const k of fresh) items.get(k).m = [];
    const queries = C.moodQueries();
    let done = 0;
    await Promise.all(
      queries.map(async (q) => {
        const found = new Set();
        for (let page = 1; page <= MOOD_PAGES; page++) {
          const d = await A.tmdb(
            "/discover/" + q.type,
            { watch_region: region, with_watch_providers: services.join("|"), with_watch_monetization_types: "flatrate", sort_by: STABLE_ORDER[q.type], page, ...q.params },
            settings
          );
          for (const r of (d && d.results) || []) found.add(q.type + ":" + r.id);
          if (!d || page >= (d.total_pages || 1)) break;
        }
        for (const k of found) {
          const it = fresh.has(k) && items.get(k);
          if (it && !it.m.includes(q.mood)) it.m.push(q.mood);
        }
        done++;
        progress(`Sorting titles by mood: ${done} of ${queries.length}`);
      })
    );
    for (const k of fresh) items.get(k).m.sort((a, b) => a - b);
  }

  /**
   * The stored catalogue if it is fresh for the region and services, else a download (only
   * the newly ticked services, when the rest is still fresh). Waits for a download already running.
   */
  function getCatalogue(settings, onProgress, force) {
    return withCatalogueLock(async () => {
      let { catalogue } = await chrome.storage.local.get("catalogue");
      const upgraded = upgradeCatalogue(catalogue);
      if (upgraded !== catalogue) {
        catalogue = upgraded;
        await chrome.storage.local.set({ catalogue });
      }
      const region = settings.region || A.guessRegion();
      const services = servicesOf(settings);
      if (!force && isFresh(catalogue, region, services)) return catalogue;
      const base = !force && isFresh(catalogue, region, catalogue && catalogue.services) ? catalogue : null;
      return downloadCatalogue(settings, onProgress, base);
    });
  }

  /** Fresh: current format, same region and services, under three days old. services may be omitted to skip that check. */
  function isFresh(catalogue, region, services) {
    return !!(
      catalogue &&
      catalogue.v === CATALOGUE_VERSION &&
      catalogue.region === region &&
      Array.isArray(catalogue.services) &&
      (!services || sameList(catalogue.services, services)) &&
      Date.now() - catalogue.at < CATALOGUE_TTL
    );
  }

  function indexCatalogue(catalogue) {
    const byTitle = new Map();
    for (const it of catalogue.items) {
      for (const t of new Set([C.norm(it.t), C.norm(it.o)])) {
        if (!t) continue;
        if (!byTitle.has(t)) byTitle.set(t, []);
        byTitle.get(t).push(it);
      }
    }
    return byTitle;
  }

  /**
   * Finds the TMDB record for a history title. Titles in the catalogue are matched from the
   * catalogue directly; others are searched, preferring exact titles, the right kind
   * (show or film) and titles on the chosen services.
   */
  async function matchTitle(item, byTitle, available, gmap, settings) {
    const want = item.kind === "series" ? "tv" : item.kind === "movie" ? "movie" : "";
    const local = (byTitle.get(C.norm(item.title)) || []).slice().sort((a, b) => (b.k.startsWith(want) ? 1 : 0) - (a.k.startsWith(want) ? 1 : 0) || b.p - a.p);
    if (local.length && (!want || local[0].k.startsWith(want + ":"))) {
      const it = local[0];
      return { key: it.k, title: it.t, genres: it.g, language: it.l };
    }
    const cacheKey = "match:" + want + ":" + C.norm(item.title);
    const cached = await A.cacheGet(cacheKey);
    if (cached !== undefined) return cached;
    const res = await A.tmdb("/search/multi", { query: item.title, include_adult: "false" }, settings);
    const hits = ((res && res.results) || []).filter((r) => r.media_type === "tv" || r.media_type === "movie");
    let best = null;
    let bestScore = -1;
    hits.forEach((r, i) => {
      const key = r.media_type + ":" + r.id;
      const names = [r.name, r.title, r.original_name, r.original_title].map(C.norm);
      let s = 0;
      if (names.includes(C.norm(item.title))) s += 3;
      if (want && r.media_type === want) s += 2;
      if (available.has(key)) s += 2;
      s -= i * 0.1; // TMDB's own relevance order breaks ties
      if (s > bestScore) {
        bestScore = s;
        best = r;
      }
    });
    const out = best
      ? {
          key: best.media_type + ":" + best.id,
          title: best.name || best.title,
          genres: C.canonicalGenres((best.genre_ids || []).map((id) => gmap[id]).filter(Boolean)),
          language: best.original_language || ""
        }
      : null;
    await A.cacheSet(cacheKey, out, 30 * C.DAY_MS);
    return out;
  }

  /**
   * Moods of the titles a profile watched: from the catalogue for titles still on the chosen services,
   * and from TMDB's keywords for the most-watched others (one cached request each).
   */
  async function addFavouriteMoods(matched, catalogue, settings, progress) {
    const byKey = new Map(catalogue.items.map((i) => [i.k, i]));
    const missing = [];
    for (const it of matched) {
      const c = byKey.get(it.key);
      if (c && Array.isArray(c.m)) it.moods = c.m.map((i) => C.MOOD_NAMES[i]).filter(Boolean);
      else missing.push(it);
    }
    const top = missing.filter((i) => i.weight > 0).sort((a, b) => b.weight - a.weight).slice(0, SOURCES);
    let done = 0;
    await Promise.all(
      top.map(async (it) => {
        try {
          it.moods = C.moodsFromKeywords(await keywordIds(it.key, settings));
        } catch (e) {
          if (e && e.code === "auth") throw e;
        }
        done++;
        if (done % 10 === 0 || done === top.length) progress(`Reading the moods of your favourites: ${done} of ${top.length}`);
      })
    );
  }

  async function keywordIds(key, settings) {
    const cacheKey = "kw:" + key;
    const cached = await A.cacheGet(cacheKey);
    if (cached !== undefined) return cached;
    const [type, id] = key.split(":");
    const d = await A.tmdb(`/${type}/${id}/keywords`, {}, settings);
    const out = ((d && (d.results || d.keywords)) || []).map((k) => k.id);
    await A.cacheSet(cacheKey, out, 30 * C.DAY_MS);
    return out;
  }

  async function recommendations(key, settings) {
    const cacheKey = "recs:" + key;
    const cached = await A.cacheGet(cacheKey);
    if (cached !== undefined) return cached;
    const [type, id] = key.split(":");
    const out = [];
    for (const page of [1, 2]) {
      const d = await A.tmdb(`/${type}/${id}/recommendations`, { page }, settings);
      for (const r of (d && d.results) || []) out.push((r.media_type || type) + ":" + r.id);
      if (!d || page >= (d.total_pages || 1)) break;
    }
    await A.cacheSet(cacheKey, out, 14 * C.DAY_MS);
    return out;
  }

  const slug = (name) => C.norm(name).replace(/\s+/g, "-") || "profile";

  /**
   * raw: {name, rows: [{title, date}], ratings: [{title, rating}]} (dates as YYYY-MM-DD)
   * Saves and returns the profile.
   */
  async function buildProfile(raw, settings, onProgress) {
    const progress = onProgress || noop;
    if (!raw || !raw.name) throw new Error("The profile needs a name");
    progress("Checking what is streaming in your region...");
    const catalogue = await getCatalogue(settings, progress);
    const byTitle = indexCatalogue(catalogue);
    const available = new Set(catalogue.items.map((i) => i.k));
    const gmap = await genreNames(settings);

    const items = C.aggregateHistory(raw.rows || []);
    const byNorm = new Map(items.map((i) => [C.norm(i.title), i]));
    for (const r of raw.ratings || []) {
      const k = C.norm(r.title);
      if (!k) continue;
      const it = byNorm.get(k);
      if (it) it.rating = r.rating;
      else {
        const add = { title: r.title, n: 1, kind: "", first: r.date || "", last: r.date || "", rating: r.rating };
        items.push(add);
        byNorm.set(k, add);
      }
    }

    let done = 0;
    const unmatched = [];
    await Promise.all(
      items.map(async (it) => {
        try {
          const m = await matchTitle(it, byTitle, available, gmap, settings);
          if (m) Object.assign(it, { key: m.key, genres: m.genres, languages: [C.languageName(m.language)].filter(Boolean), kind: it.kind || (m.key.startsWith("tv:") ? "series" : "movie") });
          else unmatched.push(it.title);
        } catch (e) {
          if (e && e.code === "auth") throw e;
          unmatched.push(it.title);
        }
        done++;
        if (done % 10 === 0 || done === items.length) progress(`Matching titles: ${done} of ${items.length}`);
      })
    );

    const today = new Date().toISOString().slice(0, 10);
    const matched = items.filter((i) => i.key);
    for (const it of matched) it.weight = C.engagementWeight(it, today);
    await addFavouriteMoods(matched, catalogue, settings, progress);
    const taste = C.buildTaste(matched);

    const sources = matched
      .filter((i) => i.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, SOURCES)
      .map((i) => ({ key: i.key, title: i.title, weight: i.weight, n: i.n }));
    const lists = {};
    done = 0;
    await Promise.all(
      sources.map(async (s) => {
        try {
          lists[s.key] = await recommendations(s.key, settings);
        } catch (e) {
          if (e && e.code === "auth") throw e;
          lists[s.key] = [];
        }
        done++;
        progress(`Finding picks from your favourites: ${done} of ${sources.length}`);
      })
    );
    const watchedKeys = new Set(matched.map((i) => i.key));
    const recs = C.scoreRecommendations(sources, lists, available, watchedKeys, PICKS);

    const watched = {};
    const watchedTitles = {};
    for (const it of items) {
      watchedTitles[C.norm(it.title)] = it.rating === -1 ? -1 : it.n;
      if (it.key) watched[it.key] = it.rating === -1 ? -1 : it.n;
    }

    const profile = {
      // profileId is set only by a rebuild, so the profile keeps its id
      id: (raw.profileId && /^[a-z0-9-]{1,48}$/.test(raw.profileId) ? raw.profileId : "") || slug(raw.name),
      name: String(raw.name).slice(0, 40),
      builtAt: Date.now(),
      region: catalogue.region,
      stats: { rows: (raw.rows || []).length, titles: items.length, matched: matched.length, rated: (raw.ratings || []).length },
      taste,
      watched,
      watchedTitles,
      recs,
      unmatched: unmatched.slice(0, 200)
    };
    await withProfilesLock(async () => {
      const { profiles = {} } = await chrome.storage.local.get("profiles");
      // The same name replaces that profile (a re-import or rebuild, which keeps its id);
      // a different name never overwrites one.
      const base = profile.id;
      for (let i = 2; profiles[profile.id] && profiles[profile.id].name !== profile.name; i++) profile.id = base + "-" + i;
      profiles[profile.id] = profile;
      await chrome.storage.local.set({ profiles, ["history:" + profile.id]: { name: profile.name, rows: raw.rows || [], ratings: raw.ratings || [] } });
    });
    progress(`Done: ${profile.name} has ${recs.length} picks from ${matched.length} matched titles.`);
    return profile;
  }

  /** Runs fn while holding a lock shared by every settings tab, so saves never overwrite each other. */
  function withProfilesLock(fn) {
    if (root.navigator && navigator.locks) return navigator.locks.request("rl-profiles", fn);
    return fn();
  }

  async function deleteProfile(id) {
    await withProfilesLock(async () => {
      const { profiles = {} } = await chrome.storage.local.get("profiles");
      delete profiles[id];
      await chrome.storage.local.set({ profiles });
      await chrome.storage.local.remove("history:" + id);
    });
  }

  // TMDB's terms allow keeping its data for at most six months. Profiles (picks, matched
  // titles) are built from it, so they are refreshed well before that and removed after it.
  // Matching reuses cached TMDB answers up to 30 days old and a catalogue up to 3 days old,
  // so the oldest TMDB data in a profile can be 33 days older than the profile itself.
  const PROFILE_REFRESH = 100 * C.DAY_MS;
  const PROFILE_MAX_AGE = (180 - 33 - 2) * C.DAY_MS;

  /** Deletes profiles built from TMDB data older than the limit; the imported Netflix history stays, ready to rebuild. */
  function expireProfiles(now) {
    return withProfilesLock(async () => {
      const { profiles = {} } = await chrome.storage.local.get("profiles");
      const t = now || Date.now();
      const old = Object.keys(profiles).filter((id) => !(t - profiles[id].builtAt < PROFILE_MAX_AGE));
      for (const id of old) delete profiles[id];
      if (old.length) await chrome.storage.local.set({ profiles });
      return old;
    });
  }

  // My list keeps a few TMDB details per saved title (name, year, genres, poster), stamped u with
  // when they were fetched. The page looks them up again after four months. A lookup can come
  // from a cache up to 14 days old, so details are dropped once their stamp is 165 days old,
  // keeping only the key and when it was saved.
  const WATCHLIST_REFRESH = 120 * C.DAY_MS;
  const WATCHLIST_MAX_AGE = (180 - 14 - 1) * C.DAY_MS;

  /** Drops My list details past the limit (also when the page is not opened for months). Returns the keys. */
  async function expireWatchlist(now) {
    const { watchlist } = await chrome.storage.local.get("watchlist");
    if (!watchlist || typeof watchlist !== "object") return [];
    const t = now || Date.now();
    const old = Object.keys(watchlist).filter((k) => {
      const w = watchlist[k];
      return w && typeof w === "object" && Object.keys(w).some((f) => f !== "at" && f !== "u") && !(t - (w.u || 0) < WATCHLIST_MAX_AGE);
    });
    for (const k of old) watchlist[k] = { at: watchlist[k].at, u: 0 };
    if (old.length) await chrome.storage.local.set({ watchlist });
    return old;
  }

  /** Profiles due a refresh, with their stored history, for the settings page to rebuild. */
  async function staleProfiles(now) {
    const { profiles = {} } = await chrome.storage.local.get("profiles");
    const t = now || Date.now();
    return Object.values(profiles).filter((p) => t - p.builtAt >= PROFILE_REFRESH);
  }

  /** Histories that no longer have a profile (expired), so they can be rebuilt. */
  async function orphanHistories() {
    const all = await chrome.storage.local.get(null);
    const profiles = all.profiles || {};
    return Object.keys(all)
      .filter((k) => k.startsWith("history:") && !profiles[k.slice(8)])
      .map((k) => ({ id: k.slice(8), ...all[k] }));
  }

  root.RLBuilder = { refreshCatalogue, getCatalogue, isFresh, servicesOf, serviceList, serviceHidden, upgradeCatalogue, NETFLIX, DEFAULT_SERVICES, buildProfile, deleteProfile, expireProfiles, expireWatchlist, staleProfiles, orphanHistories, slug, PROFILE_REFRESH, PROFILE_MAX_AGE, WATCHLIST_REFRESH, WATCHLIST_MAX_AGE };
})(typeof self !== "undefined" ? self : globalThis);
