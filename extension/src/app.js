/*
 * The Couchwise page: everything on your streaming services in your country, with ratings, filters,
 * personal picks per profile, search, and a details view with episode ratings.
 * Runs as an extension page; nothing here touches netflix.com. All outside text is
 * inserted with textContent, never as HTML.
 */
(() => {
  "use strict";
  const C = self.RLCore;
  const A = self.RLApi;
  const B = self.RLBuilder;
  const L = self.RLLookups;
  const $ = (id) => document.getElementById(id);
  const IMG = "https://image.tmdb.org/t/p/";
  const PAGE = 60;

  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  };

  const ratingClass = (r) => (r == null ? "na" : r >= 8 ? "great" : r >= 7 ? "good" : r >= 6 ? "ok" : "poor");
  const rtClass = (v) => (v == null ? "na" : v >= 60 ? "fresh" : "rotten");
  const posterUrl = (path, size) => (path && /^\/[\w.-]+$/.test(path) ? IMG + size + path : "");

  // ---------- state ----------

  let settings = null;
  let profiles = {};
  let catalogue = null; // {pool, byKey, genres, languages, region, at}
  let searchItems = null; // results of a search, or null when browsing
  const scores = new Map(); // key -> {imdb, rt} once looked up
  // Sort values are remembered until the sort itself changes, so scores that arrive while
  // scrolling, or a filter switched on and off, never reshuffle titles already on the page.
  const rankCache = new Map();
  let rankContext = "";
  let rankStale = false; // scores arrived after the sort values were worked out: offer "Re-sort"
  const SCORE_SORTS = ["rating", "rt", "match"];
  const view = { profileId: "", sort: "match", service: "", genre: "", lang: "", mood: "", kind: "", minRating: 0, hideWatched: true, ratingsWeight: 25, limit: PAGE };

  function indexCatalogue(stored) {
    const raw = B.upgradeCatalogue(stored); // one saved before services existed is Netflix's
    const pool = ((raw && raw.items) || []).map((i) => ({
      key: i.k,
      title: i.t,
      original: i.o,
      year: i.y,
      kind: i.k.startsWith("tv:") ? "series" : "movie",
      genres: i.g || [],
      langCode: i.l || "",
      languages: [C.languageName(i.l)].filter(Boolean),
      tmdbVote: i.c >= 20 ? i.v : null, // a handful of votes is noise
      popularity: i.p || 0,
      poster: i.i || "",
      moods: Array.isArray(i.m) ? i.m.map((x) => C.MOOD_NAMES[x]).filter(Boolean) : undefined,
      normTitle: C.norm(i.t),
      services: Array.isArray(i.s) ? i.s : [],
      onService: true
    }));
    const langCount = {};
    for (const x of pool) for (const l of x.languages) langCount[l] = (langCount[l] || 0) + 1;
    return {
      pool,
      byKey: new Map(pool.map((i) => [i.key, i])),
      v: raw && raw.v,
      region: raw && raw.region,
      at: raw && raw.at,
      services: (raw && raw.services) || [],
      names: (raw && raw.names) || {},
      genres: [...new Set(pool.flatMap((x) => x.genres))].sort(),
      languages: Object.entries(langCount).sort((a, b) => b[1] - a[1]).map(([l]) => l)
    };
  }

  async function loadState() {
    await B.expireProfiles(); // TMDB data is kept for at most six months
    settings = await A.getSettings();
    const got = await chrome.storage.local.get(["profiles", "catalogue", "appView"]);
    profiles = got.profiles || {};
    for (const p of Object.values(profiles)) p.recIndex = Object.fromEntries((p.recs || []).map((r) => [r.key, r]));
    catalogue = indexCatalogue(got.catalogue);
    rankContext = ""; // profiles, settings or the catalogue changed: work the sort values out again
    await preloadScores();
    Object.assign(view, pick(got.appView || {}, ["profileId", "sort", "hideWatched", "ratingsWeight"]));
    if (!profiles[view.profileId]) view.profileId = Object.keys(profiles)[0] || "";
    if (!view.profileId && view.sort === "match") view.sort = "rating";
  }

  /** Scores looked up on an earlier visit (kept two weeks), so sorting by them works from the start. */
  async function preloadScores() {
    try {
      for (const [k, v] of await L.cachedScores(catalogue.pool.map((i) => i.key))) scores.set(k, v);
    } catch (_) {
      // no cached scores; they load as titles scroll into view
    }
  }

  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

  function saveView() {
    chrome.storage.local.set({ appView: pick(view, ["profileId", "sort", "hideWatched", "ratingsWeight"]) });
  }

  // ---------- notices ----------

  function notice(parts, kind) {
    const box = $("notice");
    box.textContent = "";
    if (!parts) {
      box.hidden = true;
      return;
    }
    box.className = "notice " + (kind || "");
    // progress lines change many times a second; a screen reader should not read each one
    box.setAttribute("aria-live", kind === "progress" ? "off" : "polite");
    box.append(...[].concat(parts));
    box.hidden = false;
  }

  const settingsLink = (text) => el("a", { href: "options.html", target: "_blank", rel: "noopener" }, text || "Open settings");

  async function ensureCatalogue() {
    if (!settings.tmdbKey) {
      notice(["Welcome to Couchwise. Add your two free keys to get started. ", settingsLink("Open settings")], "warn");
      return;
    }
    const region = settings.region || A.guessRegion();
    // an empty catalogue still counts as fresh, so a country with nothing listed is not downloaded on every visit
    const fresh = B.isFresh(catalogue, region, B.servicesOf(settings));
    if (fresh) return;
    notice("Loading what is streaming on your services...", "progress");
    try {
      const raw = await B.getCatalogue(settings, (t) => notice(t, "progress"));
      catalogue = indexCatalogue(raw);
      await preloadScores();
      notice(null);
    } catch (e) {
      if (catalogue.pool.length) notice(["Could not refresh the catalogue (" + e.message + "). Showing the last one.", " ", settingsLink()], "warn");
      else notice(["Could not load the catalogue: " + e.message + ". ", settingsLink()], "error");
    }
  }

  async function checkSetup() {
    const msgs = [];
    if (!settings.omdbKey) msgs.push(["Add your OMDb key in ", settingsLink("Settings"), " to see IMDb and Rotten Tomatoes scores."]);
    const expired = await B.orphanHistories();
    if (expired.length) msgs.push(["Picks for " + expired.map((h) => h.name).join(" and ") + " expired after six months. Rebuild them in ", settingsLink("Settings"), "."]);
    else if (!Object.keys(profiles).length) msgs.push(["For personal picks, import a Netflix profile's viewing history in ", settingsLink("Settings"), "."]);
    const stale = await B.staleProfiles();
    if (stale.length) msgs.push(["Picks for " + stale.map((p) => p.name).join(" and ") + " are a few months old. Rebuild them in ", settingsLink("Settings"), "."]);
    if (msgs.length && $("notice").hidden) notice(msgs.map((m) => el("div", {}, m)), "info");
  }

  // ---------- filters and list ----------

  function fillSelect(sel, options, value) {
    sel.textContent = "";
    for (const [v, t] of options) sel.append(el("option", { value: v, selected: String(value) === String(v) }, t));
  }

  function renderControls() {
    const prof = profiles[view.profileId];
    const seg = $("profiles");
    seg.textContent = "";
    for (const p of Object.values(profiles))
      seg.append(
        el(
          "button",
          {
            type: "button",
            class: p.id === view.profileId ? "on" : "",
            "aria-pressed": p.id === view.profileId ? "true" : "false",
            onclick: () => {
              view.profileId = p.id;
              view.limit = PAGE;
              saveView();
              renderControls();
              renderList();
            }
          },
          p.name
        )
      );
    fillSelect($("sort"), [...(prof ? [["match", "Best for " + prof.name]] : []), ["rating", "IMDb rating"], ["rt", "Rotten Tomatoes"], ["popular", "Popular now"], ["newest", "Newest"]], view.sort);
    const many = catalogue.services.length > 1;
    $("service-wrap").hidden = !many;
    if (!many || !catalogue.services.includes(Number(view.service))) view.service = "";
    fillSelect($("service"), [["", "Any service"], ...catalogue.services.map((id) => [String(id), serviceName(id)])], view.service);
    fillSelect($("mood"), [["", "Any mood"], ...Object.keys(C.MOODS).map((m) => [m, m])], view.mood);
    fillSelect($("genre"), [["", "Any genre"], ...catalogue.genres.map((g) => [g, g])], view.genre);
    fillSelect($("lang"), [["", "Any language"], ...catalogue.languages.map((l) => [l, l])], view.lang);
    $("kind").value = view.kind;
    $("minRating").value = String(view.minRating);
    $("hideWatched").checked = view.hideWatched;
    $("slider").hidden = !prof;
    $("ratingsWeight").value = String(view.ratingsWeight);
  }

  function watchedBy(prof, it) {
    if (!prof) return 0;
    return (prof.watched && prof.watched[it.key]) || (prof.watchedTitles && prof.watchedTitles[it.normTitle]) || 0;
  }

  function bestRating(it) {
    const s = scores.get(it.key);
    return s && s.imdb != null ? s.imdb : it.tmdbVote;
  }

  function filtered() {
    const prof = profiles[view.profileId];
    const source = searchItems || catalogue.pool;
    const out = [];
    for (const it of source) {
      if (view.service && !(it.services || []).includes(Number(view.service))) continue;
      if (view.kind && it.kind !== view.kind) continue;
      if (view.genre && !it.genres.includes(view.genre)) continue;
      if (view.lang && !it.languages.includes(view.lang)) continue;
      if (view.mood && !C.moodMatches(view.mood, it)) continue;
      const r = bestRating(it);
      if (view.minRating && (r == null || r < view.minRating)) continue;
      // sorting by IMDb or Rotten Tomatoes leaves out titles looked up and found to have no such score
      const known = scores.get(it.key);
      if (!searchItems && known && view.sort === "rating" && known.imdb == null) continue;
      if (!searchItems && known && view.sort === "rt" && known.rt == null) continue;
      if (view.hideWatched && !searchItems && watchedBy(prof, it)) continue;
      // a title the profile has watched gets no match score: the % is a guess for unseen titles
      const seen = watchedBy(prof, it);
      const m = !prof ? { pct: 0, rec: false, why: "" } : seen ? { pct: 0, rec: false, why: "", watched: seen } : C.personalMatch(prof, it, it.key);
      // watched titles (shown when "Hide watched" is off) sort below everything unseen
      out.push({ it, r, m, s: m.watched ? -1 : C.rankScore(m.pct / 100, r, m.rec, view.ratingsWeight) });
    }
    if (searchItems) return out; // keep TMDB's relevance order for searches
    const context = [view.sort, view.profileId, view.ratingsWeight, catalogue.at].join("|");
    if (context !== rankContext) {
      rankContext = context;
      rankCache.clear();
      rankStale = false;
    }
    const valueOf = {
      match: (x) => x.s,
      rating: (x) => x.r ?? -1,
      rt: (x) => {
        const s = scores.get(x.it.key);
        return s && s.rt != null ? s.rt : -1; // not looked up yet: after the known ones until the sort changes
      },
      popular: (x) => x.it.popularity,
      newest: (x) => Number(x.it.year) || 0
    }[view.sort] || ((x) => x.it.popularity);
    for (const x of out) {
      let v = rankCache.get(x.it.key);
      if (v === undefined) {
        v = valueOf(x);
        rankCache.set(x.it.key, v);
      }
      x.v = v;
    }
    return out.sort((a, b) => b.v - a.v || b.it.popularity - a.it.popularity || (a.it.key < b.it.key ? -1 : 1));
  }

  function pillsFor(it, m, prof) {
    const s = scores.get(it.key);
    const pills = [];
    if (s && s.imdb != null) pills.push(el("span", { class: "pill " + ratingClass(s.imdb), text: "IMDb " + s.imdb.toFixed(1) }));
    else if (it.tmdbVote != null) pills.push(el("span", { class: "pill " + ratingClass(it.tmdbVote), title: "TMDB viewer rating", text: "TMDB " + it.tmdbVote.toFixed(1) }));
    if (s && s.rt != null) pills.push(el("span", { class: "pill " + rtClass(s.rt), text: "RT " + s.rt + "%" }));
    if (prof && m.watched) pills.push(el("span", { class: "pill seen", text: m.watched === -1 ? "Not for you" : "Watched" + (it.kind === "series" && m.watched > 1 ? " \u00b7 " + m.watched + " eps" : "") }));
    else if (prof && it.onService) pills.push(el("span", { class: "pill match", text: m.pct + "% match" }));
    if (!it.onService) pills.push(el("span", { class: "pill na", text: "Not on your services" }));
    else if (catalogue.services.length > 1 && it.services.length) pills.push(el("span", { class: "pill svc", text: it.services.map(serviceName).join(" · ") }));
    return pills;
  }

  const shownMatch = new Map();
  let cardObserver = null;

  function renderList() {
    const prof = profiles[view.profileId];
    const list = filtered();
    const shown = list.slice(0, view.limit);
    if (cardObserver) cardObserver.disconnect();
    cardObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          cardObserver.unobserve(e.target);
          fillScores(e.target.dataset.key);
        }
      },
      { rootMargin: "200px" }
    );
    const box = $("list");
    box.textContent = "";
    for (const x of shown) {
      shownMatch.set(x.it.key, x.m);
      const card = el(
        "button",
        { type: "button", class: "card", "data-key": x.it.key, onclick: () => openDetail(x.it) },
        el("div", { class: "poster" }, x.it.poster ? el("img", { src: posterUrl(x.it.poster, "w185"), alt: "", loading: "lazy" }) : el("span", { class: "noposter", text: x.it.title })),
        el("div", { class: "card-body" }, el("div", { class: "card-title", text: x.it.title }), el("div", { class: "muted small", text: [x.it.year, x.it.kind === "series" ? "Show" : "Film", x.it.languages[0]].filter(Boolean).join(" · ") }), el("div", { class: "pills" }, pillsFor(x.it, x.m, prof)), x.m.why ? el("div", { class: "muted small why", text: "Because you watched " + x.m.why }) : null)
      );
      box.append(card);
      if (!scores.has(x.it.key) && settings.omdbKey && settings.tmdbKey) cardObserver.observe(card);
    }
    // with the Service filter on, the count is of that service's titles: name it alone
    const where = catalogue.region ? " on " + (view.service ? serviceName(Number(view.service)) : servicesLabel()) + " (" + catalogue.region + ")" : "";
    $("summary").textContent = searchItems ? list.length + " results for “" + $("search").value.trim() + "”" : list.length.toLocaleString() + " titles" + where;
    $("more").hidden = list.length <= shown.length;
    updateFilterButtons();
  }

  const filtersOn = () => !!(view.service || view.mood || view.genre || view.lang || view.kind || view.minRating);

  const serviceName = (id) => catalogue.names[id] || (id === B.NETFLIX ? "Netflix" : "Service " + id);

  /** "Netflix", "Netflix and Disney Plus", or "3 services". */
  function servicesLabel() {
    const ids = catalogue.services.length ? catalogue.services : [B.NETFLIX];
    return ids.length <= 2 ? ids.map(serviceName).join(" and ") : ids.length + " services";
  }

  function updateFilterButtons() {
    $("clearFilters").hidden = !filtersOn();
    $("resort").hidden = !(rankStale && !searchItems && SCORE_SORTS.includes(view.sort));
  }

  /**
   * A score came in for a title already placed by a score-based sort: the list may be out of order.
   * Also counted during a search, since the browse list underneath keeps its places; the button
   * itself only shows once the search is cleared.
   */
  function scoreArrived(key) {
    if (SCORE_SORTS.includes(view.sort) && rankCache.has(key)) {
      rankStale = true;
      updateFilterButtons();
    }
  }

  const filling = new Set();
  let warnedLimit = false;
  async function fillScores(key) {
    if (!key || scores.has(key) || filling.has(key)) return;
    filling.add(key);
    try {
      const r = await L.scoresFor(key);
      scores.set(key, r && r.found ? { imdb: r.imdb, rt: r.rt } : { imdb: null, rt: null });
      scoreArrived(key);
    } catch (e) {
      if (e && (e.code === "limit" || e.code === "auth") && !warnedLimit) {
        warnedLimit = true;
        notice([e.message + ". ", settingsLink()], "warn");
      }
      return; // not stored, so it can try again later
    } finally {
      filling.delete(key);
    }
    // Redraw only this card's pills; re-sorting while scrolling would make cards jump.
    const card = $("list").querySelector('.card[data-key="' + CSS.escape(key) + '"] .pills');
    const it = (searchItems && searchItems.find((x) => x.key === key)) || catalogue.byKey.get(key);
    if (card && it) card.replaceChildren(...pillsFor(it, shownMatch.get(key) || { pct: 0 }, profiles[view.profileId]));
  }

  // ---------- search ----------

  let genreMap = null;
  async function genres() {
    if (genreMap) return genreMap;
    const [tv, mv] = await Promise.all([A.tmdb("/genre/tv/list"), A.tmdb("/genre/movie/list")]);
    genreMap = {};
    for (const g of [...((tv && tv.genres) || []), ...((mv && mv.genres) || [])]) genreMap[g.id] = g.name;
    return genreMap;
  }

  let searchToken = 0;
  async function runSearch(q) {
    const token = ++searchToken;
    if (!q) {
      searchItems = null;
      view.limit = PAGE;
      renderList();
      return;
    }
    if (!settings.tmdbKey) return notice(["Add your TMDB key to search. ", settingsLink()], "warn");
    if ($("notice").classList.contains("error")) notice(null);
    $("summary").textContent = "Searching...";
    try {
      const [res, gmap] = await Promise.all([A.tmdb("/search/multi", { query: q, include_adult: "false" }), genres()]);
      if (token !== searchToken) return;
      searchItems = ((res && res.results) || [])
        .filter((r) => r.media_type === "tv" || r.media_type === "movie")
        .map((r) => {
          const key = r.media_type + ":" + r.id;
          const known = catalogue.byKey.get(key);
          if (known) return known;
          return {
            key,
            title: r.name || r.title || "",
            original: r.original_name || r.original_title || "",
            year: (r.first_air_date || r.release_date || "").slice(0, 4),
            kind: r.media_type === "tv" ? "series" : "movie",
            genres: C.canonicalGenres((r.genre_ids || []).map((id) => gmap[id]).filter(Boolean)),
            langCode: r.original_language || "",
            languages: [C.languageName(r.original_language)].filter(Boolean),
            tmdbVote: r.vote_count >= 20 ? Math.round(r.vote_average * 10) / 10 : null,
            popularity: r.popularity || 0,
            poster: /^\/[\w.-]+$/.test(r.poster_path || "") ? r.poster_path : "",
            normTitle: C.norm(r.name || r.title),
            services: [],
            onService: false
          };
        });
      view.limit = PAGE;
      renderList();
    } catch (e) {
      if (token !== searchToken) return;
      notice(["Search failed: " + e.message + ". ", settingsLink()], "error");
      searchItems = null;
      renderList();
    }
  }

  // ---------- details ----------

  let detailToken = 0;
  let lastFocus = null;
  let lastKey = "";

  function closeDetail() {
    $("detail").hidden = true;
    $("detail-backdrop").hidden = true;
    detailToken++;
    // the card may have been redrawn while the details were open; find it again by key
    const back = lastFocus && lastFocus.isConnected && lastFocus !== document.body ? lastFocus : $("list").querySelector('.card[data-key="' + CSS.escape(lastKey) + '"]') || $("search");
    back.focus();
  }

  /** Keeps Tab inside the open details, as a modal dialog should. */
  function trapFocus(e) {
    if (e.key !== "Tab" || $("detail").hidden) return;
    const items = [...$("detail").querySelectorAll("a[href], button:not([disabled])")].filter((x) => x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !$("detail").contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !$("detail").contains(document.activeElement))) {
      e.preventDefault();
      first.focus();
    }
  }

  function score(name, value, sub, cls, href) {
    const inner = [el("div", { class: "score-name", text: name }), el("div", { class: "score-val " + cls, text: value }), el("div", { class: "muted small", text: sub || "" })];
    return href ? el("a", { class: "score", href, target: "_blank", rel: "noopener noreferrer" }, inner) : el("div", { class: "score" }, inner);
  }

  function errorBox(what, e) {
    return el("div", { class: "muted" }, what + ": " + ((e && e.message) || "unavailable") + " ", e && (e.code === "auth" || e.code === "nokey") ? settingsLink() : null);
  }

  // ---------- surprise me ----------

  const SURPRISE_POOL = 25; // a random pick among this many of the best candidates
  const recentSurprises = []; // the last few picks, so "Another one" does not repeat them

  /**
   * A well-rated title the profile has not watched, from the list as filtered now (services,
   * mood, genre and the rest), best for the profile's taste or, with no profile, best rated.
   */
  function surprisePick() {
    const prof = profiles[view.profileId];
    const saved = searchItems;
    searchItems = null; // pick from the catalogue, not from search results
    let list;
    try {
      list = filtered().filter((x) => !x.m.watched && x.it.onService);
    } finally {
      searchItems = saved;
    }
    // well rated first; relax only when the filters leave too few
    let good = list.filter((x) => x.r != null && x.r >= 7);
    if (good.length < 5) good = list.filter((x) => x.r != null && x.r >= 6);
    if (!good.length) good = list;
    if (!good.length) return null;
    const value = (x) => (prof ? C.rankScore(x.m.pct / 100, x.r, x.m.rec, 50) : x.r ?? 0);
    good.sort((a, b) => value(b) - value(a) || b.it.popularity - a.it.popularity);
    const best = good.slice(0, SURPRISE_POOL);
    let pool = best.filter((x) => !recentSurprises.includes(x.it.key));
    // every candidate was shown lately: allow repeats, but not the one on screen now
    if (!pool.length) pool = best.length > 1 ? best.filter((x) => x.it.key !== recentSurprises[recentSurprises.length - 1]) : best;
    const x = pool[Math.floor(Math.random() * pool.length)];
    recentSurprises.push(x.it.key);
    if (recentSurprises.length > 10) recentSurprises.shift();
    return x;
  }

  /** A short note, from real data only, on why the pick is worth watching. */
  function whyWatch(x) {
    const it = x.it;
    const prof = profiles[view.profileId];
    const parts = [];
    if (prof && x.m.pct >= 60) parts.push(x.m.why ? `A ${x.m.pct}% match for ${prof.name}, because you watched ${x.m.why}.` : `A ${x.m.pct}% match for ${prof.name}'s taste.`);
    const s = scores.get(it.key);
    const imdb = s && s.imdb != null ? s.imdb : null;
    const rt = s && s.rt != null ? s.rt : null;
    if (imdb != null && rt != null && rt >= 75) parts.push(`Rated ${imdb.toFixed(1)} on IMDb and ${rt}% on Rotten Tomatoes.`);
    else if (imdb != null) parts.push(`Rated ${imdb.toFixed(1)} on IMDb.`);
    else if (it.tmdbVote != null) parts.push(`Viewers rate it ${it.tmdbVote.toFixed(1)} on TMDB.`);
    const kind = [it.year, it.languages[0], (it.genres[0] || "").toLowerCase(), it.kind === "series" ? "show" : "film"].filter(Boolean).join(" ");
    // "an" before a vowel sound: "an English", "an 1899", "an 11..."; but "a Ukrainian", "a Uyghur"
    parts.push(`A${/^(?!u[kyn])([aeiou]|8|11|18)/i.test(kind) ? "n" : ""} ${kind}.`);
    if (it.moods && it.moods.length) parts.push("Mood: " + it.moods.slice(0, 3).join(", ").toLowerCase() + ".");
    if (catalogue.services.length > 1 && it.services.length) parts.push("On " + it.services.map(serviceName).join(" and ") + ".");
    return parts.join(" ");
  }

  function surprise() {
    const x = surprisePick();
    if (!x) {
      notice("Nothing to suggest with these filters. Clear some filters and try again.", "info");
      return;
    }
    openDetail(x.it, whyWatch(x));
  }

  /**
   * Netflix titles open Netflix's own search. For any other service, or a title on none of
   * them, TMDB's "where to watch" page (JustWatch's links for the country) shows every way to watch it.
   */
  function watchLinks(it, type, id) {
    const links = [];
    const onNetflix = (it.services || []).includes(B.NETFLIX);
    if (onNetflix) links.push(el("a", { class: "btn", href: "https://www.netflix.com/search?q=" + encodeURIComponent(it.title), target: "_blank", rel: "noopener noreferrer" }, "Watch on Netflix"));
    const others = (it.services || []).filter((s) => s !== B.NETFLIX);
    if (others.length || !onNetflix) {
      const region = catalogue.region || settings.region || A.guessRegion();
      links.push(el("a", { class: onNetflix ? "btn quiet" : "btn", href: "https://www.themoviedb.org/" + type + "/" + id + "/watch?locale=" + encodeURIComponent(region), target: "_blank", rel: "noopener noreferrer" }, "Where to watch"));
    }
    return links;
  }

  async function openDetail(it, why) {
    const token = ++detailToken;
    // "Another one" opens a title from inside the details: keep returning focus to what opened them first
    if (!$("detail").contains(document.activeElement)) lastFocus = document.activeElement;
    lastKey = it.key;
    const box = $("detail");
    box.textContent = "";
    const close = el("button", { class: "x", type: "button", "aria-label": "Close", onclick: closeDetail }, "×");
    const [type, id] = it.key.split(":");
    const head = el(
      "div",
      { class: "detail-head" },
      it.poster ? el("img", { class: "detail-poster", src: posterUrl(it.poster, "w342"), alt: "" }) : null,
      el(
        "div",
        {},
        el("h2", { text: it.title }),
        el("div", { class: "muted", text: [it.year, it.kind === "series" ? "Show" : "Film", it.languages[0], it.genres.join(", ")].filter(Boolean).join(" · ") }),
        el(
          "div",
          { class: "actions" },
          ...watchLinks(it, type, id),
          el("a", { class: "btn quiet", href: "https://www.themoviedb.org/" + type + "/" + id, target: "_blank", rel: "noopener noreferrer" }, "TMDB page"),
          why ? el("button", { type: "button", class: "btn quiet", id: "surprise-again", onclick: surprise }, "Another one") : null
        )
      )
    );
    const scoresBox = el("div", { class: "scores" }, el("div", { class: "muted", text: "Looking up scores..." }));
    const personal = el("div", { class: "facts" });
    if (it.moods && it.moods.length) personal.append(el("div", {}, el("b", { text: "Mood: " }), it.moods.join(", ")));
    const about = el("div", { class: "about" });
    const episodesBox = el("div", { class: "episodes" });
    const note = why ? el("div", { class: "why-watch", role: "note" }, el("b", { text: "Why watch it: " }), why) : null;
    box.append(close, head, note, scoresBox, personal, about, episodesBox);
    box.hidden = false;
    $("detail-backdrop").hidden = false;
    close.focus();

    for (const p of Object.values(profiles)) {
      const w = watchedBy(p, it);
      let text;
      if (w === -1) text = "rated it thumbs down";
      else if (w) text = it.kind === "series" && w > 1 ? "watched " + w + " episodes" : "watched";
      else {
        const m = C.personalMatch(p, it, it.key);
        text = m.pct + "% match" + (m.why ? ", because you watched " + m.why : "");
      }
      personal.append(el("div", {}, el("b", { text: p.name + ": " }), text));
    }

    let d = null;
    let detailsFailed = false;
    try {
      d = await L.details({ key: it.key });
    } catch (e) {
      detailsFailed = true;
      if (token === detailToken) about.append(errorBox("Details", e));
    }
    if (token !== detailToken) return;
    if (d) {
      if (d.overview) about.append(el("p", { class: "overview", text: d.overview }));
      if (d.keywords.length) about.append(el("div", { class: "label", text: "Tags on TMDB" }), el("div", { class: "chips" }, d.keywords.map((k) => el("span", { class: "chip", text: k }))));
      if (d.reviewCount) about.append(el("a", { class: "reviews", href: "https://www.themoviedb.org/" + type + "/" + id + "/reviews", target: "_blank", rel: "noopener noreferrer" }, "Read " + d.reviewCount + " review" + (d.reviewCount === 1 ? "" : "s") + " on TMDB"));
    }
    const links = C.ratingLinks({ title: it.title, originalTitle: (d && d.originalTitle) || it.original, language: (d && d.originalLanguage) || it.langCode, kind: it.kind, year: it.year });
    if (links.length) about.append(el("div", { class: "label", text: "More ratings" }), el("div", { class: "chips" }, links.map((l) => el("a", { class: "chip out", href: l.url, target: "_blank", rel: "noopener noreferrer" }, l.site))));

    scoresBox.textContent = "";
    if (!settings.omdbKey) scoresBox.append(el("div", { class: "muted" }, "Add your OMDb key to see IMDb and Rotten Tomatoes scores. ", settingsLink()));
    else if (detailsFailed) scoresBox.append(el("div", { class: "muted", text: "Scores could not be looked up, because the title's details did not load. Try again in a moment." }));
    else if (!d || !d.imdbID) scoresBox.append(el("div", { class: "muted", text: "No IMDb entry found for this title." }));
    else {
      let s = null;
      try {
        s = await L.lookup({ imdbID: d.imdbID });
      } catch (e) {
        if (token === detailToken) scoresBox.append(errorBox("Scores", e));
      }
      if (token !== detailToken) return;
      if (s && s.found) {
        const had = scores.get(it.key);
        scores.set(it.key, { imdb: s.imdb, rt: s.rt });
        if (!had || had.imdb !== s.imdb || had.rt !== s.rt) scoreArrived(it.key); // a score already known moves nothing
        scoresBox.append(
          score("IMDb", s.imdb != null ? s.imdb.toFixed(1) + "/10" : "n/a", s.votes ? C.fmtVotes(s.votes) + " votes" : "", ratingClass(s.imdb), "https://www.imdb.com/title/" + s.imdbID + "/"),
          score("Rotten Tomatoes", s.rt != null ? s.rt + "%" : "n/a", "critics", rtClass(s.rt), "https://www.rottentomatoes.com/search?search=" + encodeURIComponent(it.title)),
          ...(s.metacritic != null ? [score("Metacritic", String(s.metacritic), "critics", ratingClass(s.metacritic / 10), null)] : [])
        );
        if (s.awards) personal.prepend(el("div", {}, el("b", { text: "Awards: " }), s.awards));
      } else if (s) scoresBox.append(el("div", { class: "muted", text: "No scores found for this title." }));
    }

    if (it.kind === "series" && d && d.imdbID && settings.omdbKey) {
      episodesBox.append(el("div", { class: "muted", text: "Episode ratings: loading..." }));
      try {
        const e = await L.episodes({ imdbID: d.imdbID, seasons: d.seasons });
        if (token !== detailToken) return;
        episodesBox.textContent = "";
        episodesBox.append(renderEpisodes(e));
      } catch (e) {
        if (token !== detailToken) return;
        episodesBox.textContent = "";
        episodesBox.append(errorBox("Episode ratings", e));
      }
    }
  }

  function renderEpisodes(e) {
    const wrap = el("div", {}, el("div", { class: "label", text: "Episode ratings" }));
    const seasons = (e && e.seasons) || [];
    if (!seasons.length) {
      wrap.append(el("div", { class: "muted", text: "No episode ratings found." }));
      return wrap;
    }
    const grid = el("div", { class: "ep-grid", role: "table", "aria-label": "Episode ratings by season" });
    for (const s of seasons) {
      const avg = C.average(s.episodes.filter((x) => x.src !== "tmdb").map((x) => x.rating));
      grid.append(
        el(
          "div",
          { class: "season", role: "row" },
          el("span", { class: "season-name", role: "rowheader", text: "S" + s.season }),
          el("span", { class: "season-avg " + ratingClass(avg), title: "Season average (IMDb)", text: avg != null ? avg.toFixed(1) : "-" }),
          el(
            "span",
            { class: "cells" },
            s.episodes.map((x) => {
              const label = "S" + s.season + "E" + x.ep + " " + x.title + ": " + (x.rating == null ? "no rating" : x.rating + (x.src === "tmdb" ? " on TMDB (IMDb has no rating)" : " on IMDb"));
              return el("span", { class: "cell " + ratingClass(x.rating) + (x.src === "tmdb" ? " tmdb" : ""), role: "cell", title: label, "aria-label": label }, x.rating != null ? x.rating.toFixed(1) : "-");
            })
          )
        )
      );
    }
    wrap.append(grid);
    const all = seasons.flatMap((s) => s.episodes);
    if (all.filter((x) => x.rating == null).length * 2 > all.length)
      wrap.append(el("div", { class: "muted small", text: "Most episodes show \"-\" because too few people have rated them on IMDb or TMDB yet." }));
    if (seasons.some((s) => s.episodes.some((x) => x.src === "tmdb")))
      wrap.append(el("div", { class: "muted small", text: "Underlined numbers are TMDB viewer ratings, shown where IMDb has none. TMDB ratings usually run a little lower than IMDb." }));
    const best = seasons
      .flatMap((s) => s.episodes.map((x) => ({ ...x, s: s.season })))
      .filter((x) => x.rating != null && x.src !== "tmdb")
      .sort((a, b) => b.rating - a.rating)[0];
    if (best) wrap.append(el("div", { class: "muted small", text: "Best rated episode: S" + best.s + "E" + best.ep + " " + best.title + " (" + best.rating + ")" }));
    return wrap;
  }

  // ---------- wiring ----------

  function onFilter(id, key, parse) {
    $(id).addEventListener("change", (e) => {
      view[key] = parse ? parse(e.target) : e.target.value;
      view.limit = PAGE;
      if (["sort", "hideWatched", "ratingsWeight"].includes(key)) saveView();
      renderList();
    });
  }

  async function init() {
    await loadState();
    renderControls();
    renderList();
    onFilter("sort", "sort");
    onFilter("service", "service");
    onFilter("mood", "mood");
    onFilter("genre", "genre");
    onFilter("lang", "lang");
    onFilter("kind", "kind");
    onFilter("minRating", "minRating", (t) => parseFloat(t.value) || 0);
    onFilter("hideWatched", "hideWatched", (t) => t.checked);
    onFilter("ratingsWeight", "ratingsWeight", (t) => parseInt(t.value, 10) || 0);
    $("resort").addEventListener("click", () => {
      rankContext = ""; // work every sort value out again with the scores loaded so far
      renderList();
      $("sort").focus(); // the button hides itself; keep keyboard focus on something visible
    });
    $("clearFilters").addEventListener("click", () => {
      Object.assign(view, { service: "", mood: "", genre: "", lang: "", kind: "", minRating: 0, limit: PAGE });
      renderControls();
      renderList();
      $("sort").focus();
    });
    $("surprise").addEventListener("click", surprise);
    $("more").addEventListener("click", () => {
      view.limit += PAGE;
      renderList();
    });
    let timer = null;
    $("search").addEventListener("input", (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => runSearch(e.target.value.trim()), 400);
    });
    $("search-form").addEventListener("submit", (e) => {
      e.preventDefault();
      clearTimeout(timer);
      runSearch($("search").value.trim());
    });
    $("home").addEventListener("click", (e) => {
      e.preventDefault();
      $("search").value = "";
      runSearch("");
    });
    $("detail-backdrop").addEventListener("click", closeDetail);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("detail").hidden) closeDetail();
      else trapFocus(e);
    });
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== "local" || !(changes.settings || changes.profiles || changes.catalogue)) return;
      await loadState();
      renderControls();
      renderList();
      if (changes.settings || changes.catalogue) ensureCatalogue().then(() => {
        renderControls();
        renderList();
      });
    });
    await ensureCatalogue();
    renderControls();
    renderList();
    await checkSetup();
  }

  init().catch((e) => notice("Something went wrong: " + ((e && e.message) || e), "error"));
})();
