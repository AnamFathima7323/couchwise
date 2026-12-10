/*
 * Settings, cache and the two web services (OMDb for IMDb / Rotten Tomatoes / Metacritic,
 * TMDB for genres, reviews, recommendations and what is on each streaming service).
 * Loaded by the background worker (importScripts) and by the extension's pages (<script>).
 */
(function (root) {
  "use strict";

  const DEFAULT_SETTINGS = {
    omdbKey: "",
    tmdbKey: "",
    region: "",
    services: [8], // TMDB provider ids; 8 is Netflix
    omdbDailyLimit: 950
  };

  async function getSettings() {
    const { settings } = await chrome.storage.local.get("settings");
    return { ...DEFAULT_SETTINGS, ...(settings || {}) };
  }

  async function saveSettings(patch) {
    const cur = await getSettings();
    const next = { ...cur, ...patch };
    await chrome.storage.local.set({ settings: next });
    return next;
  }

  /** Two-letter region from the browser locale ("en-AE" -> "AE"), "US" if none. */
  function guessRegion() {
    try {
      const loc = new Intl.Locale(navigator.language || "en-US").maximize();
      return loc.region || "US";
    } catch (_) {
      return "US";
    }
  }

  // ---------- cache ----------

  const CACHE_PREFIX = "c:";

  async function cacheGet(key) {
    const k = CACHE_PREFIX + key;
    const got = await chrome.storage.local.get(k);
    const hit = got[k];
    if (!hit || (hit.exp && hit.exp < Date.now())) return undefined;
    return hit.v;
  }

  async function cacheSet(key, value, ttlMs) {
    await chrome.storage.local.set({ [CACHE_PREFIX + key]: { v: value, exp: ttlMs ? Date.now() + ttlMs : 0 } });
  }

  /** Many cache entries in one storage read: {key: value} for the ones present and not expired. */
  async function cacheGetMany(keys) {
    const got = keys.length ? await chrome.storage.local.get(keys.map((k) => CACHE_PREFIX + k)) : {};
    const now = Date.now();
    const out = {};
    for (const k of keys) {
      const hit = got[CACHE_PREFIX + k];
      if (hit && !(hit.exp && hit.exp < now)) out[k] = hit.v;
    }
    return out;
  }

  /** Removes expired cache entries. Returns how many were removed. */
  async function pruneCache() {
    const all = await chrome.storage.local.get(null);
    const now = Date.now();
    const dead = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX) && all[k] && all[k].exp && all[k].exp < now);
    if (dead.length) await chrome.storage.local.remove(dead);
    return dead.length;
  }

  /** Removes every cached lookup and the catalogue, keeping settings, profiles and histories. */
  async function clearCache() {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX) || k === "omdbBudget" || k === "catalogue");
    if (keys.length) await chrome.storage.local.remove(keys);
    return keys.length;
  }

  // ---------- concurrency ----------

  function createLimiter(max) {
    let active = 0;
    const queue = [];
    const next = () => {
      if (active >= max || !queue.length) return;
      active++;
      const { fn, resolve, reject } = queue.shift();
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          active--;
          next();
        });
    };
    return (fn) =>
      new Promise((resolve, reject) => {
        queue.push({ fn, resolve, reject });
        next();
      });
  }

  class ApiError extends Error {
    constructor(message, code) {
      super(message);
      this.code = code;
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** bodyOn401: return the JSON body of a 401 instead of throwing (OMDb explains its errors there). */
  async function fetchJson(url, init, attempts, bodyOn401) {
    let lastErr;
    for (let i = 0; i < (attempts || 3); i++) {
      let r;
      try {
        r = await fetch(url, init);
      } catch (e) {
        lastErr = new ApiError("Network error: " + (e && e.message ? e.message : e), "network");
        await sleep(500 * (i + 1));
        continue;
      }
      if (r.status === 429 || r.status >= 500) {
        const wait = Math.min(10, parseFloat(r.headers.get("Retry-After")) || i + 1) * 1000;
        lastErr = new ApiError("Service busy (HTTP " + r.status + ")", "busy");
        await sleep(wait);
        continue;
      }
      if (r.status === 401) {
        if (bodyOn401) {
          const body = await r.json().catch(() => null);
          if (body) return body;
        }
        throw new ApiError("The key was rejected", "auth");
      }
      if (r.status === 404) return null;
      if (!r.ok) throw new ApiError("HTTP " + r.status, "http");
      return r.json();
    }
    throw lastErr;
  }

  // ---------- OMDb ----------

  const omdbLimit = createLimiter(3);
  let budgetChain = Promise.resolve();

  /** Counts one OMDb request against today's budget; false when the budget is used up. */
  function takeOmdbBudget(limit) {
    // The settings page and the Couchwise page may both look titles up; a lock shared by
    // every extension page keeps the daily count exact.
    const locked = (fn) => (root.navigator && navigator.locks ? navigator.locks.request("rl-omdb-budget", fn) : fn());
    const step = budgetChain.then(() => locked(async () => {
      const today = new Date().toISOString().slice(0, 10);
      const { omdbBudget } = await chrome.storage.local.get("omdbBudget");
      const b = omdbBudget && omdbBudget.day === today ? omdbBudget : { day: today, used: 0 };
      if (b.used >= limit) return false;
      b.used += 1;
      await chrome.storage.local.set({ omdbBudget: b });
      return true;
    }));
    budgetChain = step.catch(() => {});
    return step;
  }

  /** Returns the OMDb record, or null when OMDb has no such title. */
  async function omdb(params, settings) {
    const s = settings || (await getSettings());
    if (!s.omdbKey) throw new ApiError("Add your OMDb key in the extension settings", "nokey");
    if (!(await takeOmdbBudget(s.omdbDailyLimit))) throw new ApiError("Today's OMDb lookups are used up; more tomorrow", "limit");
    const url = new URL("https://www.omdbapi.com/");
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    url.searchParams.set("apikey", s.omdbKey);
    const j = await omdbLimit(() => fetchJson(url.toString(), undefined, 3, true));
    if (!j) return null;
    if (j.Response === "True") return j;
    const err = String(j.Error || "");
    if (/invalid api key/i.test(err)) throw new ApiError("The OMDb key was rejected (check it, or activate it from OMDb's email)", "auth");
    if (/limit/i.test(err)) throw new ApiError("OMDb's daily limit for this key is reached", "limit");
    if (/key/i.test(err)) throw new ApiError("OMDb: " + err, "auth");
    return null; // "Movie not found!", "Series or episode not found!", ...
  }

  // ---------- TMDB ----------

  const tmdbLimit = createLimiter(6);

  async function tmdb(path, params, settings) {
    const s = settings || (await getSettings());
    if (!s.tmdbKey) throw new ApiError("Add your TMDB key in the extension settings", "nokey");
    const url = new URL("https://api.themoviedb.org/3" + path);
    for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    const init = {};
    // A long key is a v4 "read access token"; a 32-character one is a v3 API key.
    if (s.tmdbKey.length > 40) init.headers = { Authorization: "Bearer " + s.tmdbKey };
    else url.searchParams.set("api_key", s.tmdbKey);
    try {
      return await tmdbLimit(() => fetchJson(url.toString(), init));
    } catch (e) {
      if (e.code === "auth") throw new ApiError("The TMDB key was rejected", "auth");
      throw e;
    }
  }

  root.RLApi = {
    DEFAULT_SETTINGS,
    cacheGetMany,
    getSettings,
    saveSettings,
    guessRegion,
    cacheGet,
    cacheSet,
    pruneCache,
    clearCache,
    createLimiter,
    ApiError,
    omdb,
    tmdb
  };
})(typeof self !== "undefined" ? self : globalThis);
