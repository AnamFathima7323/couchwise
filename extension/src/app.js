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
  const view = { profileId: "", sort: "match", service: "", genre: "", lang: "", mood: "", kind: "", years: "", yearFrom: "", yearTo: "", minRating: 0, hideWatched: true, ratingsWeight: 25, listOnly: false, limit: PAGE };
  // titles saved with the heart: key -> {t, o, y, g, l, i, at, u}, enough to show them even after
  // they leave the catalogue. at: when saved. u: when the TMDB details in it were last fetched;
  // TMDB's terms allow keeping them six months, so they are refreshed before then, and dropped
  // (keeping only the key) if they cannot be
  let watchlist = {};
  const thisYear = () => new Date().getFullYear();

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
    const got = await chrome.storage.local.get(["profiles", "catalogue", "appView", "watchlist"]);
    profiles = got.profiles || {};
    watchlist = cleanWatchlist(got.watchlist);
    for (const p of Object.values(profiles)) p.recIndex = Object.fromEntries((p.recs || []).map((r) => [r.key, r]));
    catalogue = indexCatalogue(got.catalogue);
    rankContext = ""; // profiles, settings or the catalogue changed: work the sort values out again
    await preloadScores();
    const listSort = view.listOnly && view.sort === "saved"; // a reload while in My list keeps its sort
    Object.assign(view, pick(got.appView || {}, ["profileId", "sort", "hideWatched", "ratingsWeight"]));
    if (!profiles[view.profileId]) view.profileId = Object.keys(profiles)[0] || "";
    if (view.sort === "saved") view.sort = "match"; // only offered in My list
    if (!view.profileId && view.sort === "match") view.sort = "popular"; // the whole list; the IMDb and RT sorts show only titles checked so far
    outsideSort = view.sort;
    if (listSort) view.sort = "saved";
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

  // ---------- watchlist ----------

  function cleanWatchlist(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [k, v] of Object.entries(raw)) if (/^(movie|tv):\d+$/.test(k) && v && typeof v === "object") out[k] = v;
    return out;
  }

  const isSaved = (it) => Object.prototype.hasOwnProperty.call(watchlist, it.key);

  /** The saved titles, as catalogue items where they are on the services, else from what was saved. */
  function savedItems() {
    return Object.entries(watchlist)
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
      .map(([key, w]) => {
        const known = catalogue.byKey.get(key);
        if (known) return known;
        const lang = typeof w.l === "string" ? w.l : "";
        return {
          key,
          title: String(w.t || "Saved title"),
          original: String(w.o || ""),
          year: String(w.y || ""),
          kind: key.startsWith("tv:") ? "series" : "movie",
          genres: Array.isArray(w.g) ? w.g.map(String) : [],
          langCode: lang,
          languages: [C.languageName(lang)].filter(Boolean),
          tmdbVote: null,
          popularity: 0,
          poster: /^\/[\w.-]+$/.test(w.i || "") ? w.i : "",
          normTitle: C.norm(w.t),
          services: [],
          onService: false
        };
      });
  }

  // what this page wrote to "watchlist", until Chrome reports each write back as a storage
  // change; an older write reported after a newer one must not undo the newer one
  const ownWrites = [];
  // Chrome hands stored objects back with their keys in A-Z order: compare that way
  const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
  const stable = (v) => JSON.stringify(sortKeys(v === undefined ? {} : v));
  function writeWatchlist() {
    ownWrites.push(stable(watchlist));
    if (ownWrites.length > 20) ownWrites.shift();
    return chrome.storage.local.set({ watchlist });
  }

  async function toggleSaved(it) {
    if (isSaved(it)) delete watchlist[it.key];
    else watchlist[it.key] = { ...detailsOf(it), at: Date.now() };
    await writeWatchlist();
    for (const b of document.querySelectorAll('.heart[data-key="' + CSS.escape(it.key) + '"], .save-btn')) {
      if (b.dataset.key === it.key) paintHeart(b, it);
    }
    updateListButton();
  }

  /** The TMDB details My list keeps for a title, stamped with when they were fetched. */
  function detailsOf(it, when) {
    const at = it.onService && catalogue.at ? catalogue.at : Date.now(); // a catalogue title's details are as old as the catalogue
    return { t: it.title, o: it.original || "", y: it.year || "", g: it.genres || [], l: it.langCode || "", i: it.poster || "", u: when || at };
  }

  /**
   * Keeps My list's TMDB details younger than six months: titles still on your services take the
   * catalogue's details; others are looked up again after four months; any still older than the
   * limit keep only their key, and show as "Saved title" until a lookup works.
   */
  async function refreshWatchlist() {
    const now = Date.now();
    let changed = false;
    for (const [key, w] of Object.entries(watchlist)) {
      const known = catalogue.byKey.get(key);
      if (known) {
        const fresh = detailsOf(known);
        if (fresh.u > (w.u || 0)) {
          watchlist[key] = { ...fresh, at: w.at };
          changed = true;
        }
        continue;
      }
      if (now - (w.u || 0) < B.WATCHLIST_REFRESH) continue;
      let d = null;
      if (settings.tmdbKey)
        try {
          d = await L.details({ key });
        } catch (_) {
          // offline or no key: tried again next visit
        }
      if (!Object.prototype.hasOwnProperty.call(watchlist, key)) continue; // taken off the list while TMDB answered
      if (d && d.title) {
        watchlist[key] = { t: d.title, o: d.originalTitle, y: d.year, g: d.genres || [], l: d.originalLanguage, i: d.poster, u: now, at: w.at };
        changed = true;
      } else if (now - (w.u || 0) >= B.WATCHLIST_MAX_AGE && w.t !== undefined) {
        watchlist[key] = { at: w.at, u: 0 };
        changed = true;
      }
    }
    if (!changed) return false;
    await writeWatchlist();
    return true;
  }

  function paintHeart(b, it) {
    const on = isSaved(it);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    if (b.classList.contains("heart")) {
      b.textContent = on ? "\u2665" : "\u2661";
      b.setAttribute("aria-label", "Save " + it.title + " to My list"); // aria-pressed says whether it is saved; a toggle's name stays the same
      b.title = on ? "Saved to My list" : "Save to My list";
    } else b.textContent = on ? "\u2665 Saved" : "\u2661 Save to My list";
  }

  function updateListButton() {
    const n = Object.keys(watchlist).length;
    const b = $("myList");
    b.textContent = (view.listOnly ? "\u2665" : "\u2661") + " My list" + (n ? " (" + n + ")" : "");
    b.setAttribute("aria-pressed", view.listOnly ? "true" : "false");
  }

  let outsideSort = "rating"; // the sort chosen for the full list, kept while My list sorts by "Recently saved"

  function saveView() {
    if (view.sort !== "saved") outsideSort = view.sort;
    const keep = pick(view, ["profileId", "sort", "hideWatched", "ratingsWeight"]);
    keep.sort = outsideSort; // My list's own sort is not kept for the next visit
    chrome.storage.local.set({ appView: keep });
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
    fillSelect($("sort"), [...(prof ? [["match", "Best for " + prof.name]] : []), ["rating", "IMDb rating"], ["rt", "Rotten Tomatoes"], ["popular", "Popular now"], ["newest", "Newest"], ...(view.listOnly ? [["saved", "Recently saved"]] : [])], view.sort);
    const many = catalogue.services.length > 1;
    $("service-wrap").hidden = !many;
    if (!many || !catalogue.services.includes(Number(view.service))) view.service = "";
    fillSelect($("service"), [["", "Any service"], ...catalogue.services.map((id) => [String(id), serviceName(id)])], view.service);
    fillSelect($("mood"), [["", "Any mood"], ...Object.keys(C.MOODS).map((m) => [m, m])], view.mood);
    fillSelect($("genre"), [["", "Any genre"], ...catalogue.genres.map((g) => [g, g])], view.genre);
    fillSelect($("lang"), [["", "Any language"], ...catalogue.languages.map((l) => [l, l])], view.lang);
    const years = yearChoices();
    if (!years.some(([v]) => v === view.years)) view.years = ""; // a decade the catalogue no longer has
    fillSelect($("years"), years, view.years);
    $("year-range").hidden = view.years !== "custom";
    $("yearFrom").value = view.yearFrom;
    $("yearTo").value = view.yearTo;
    $("kind").value = view.kind;
    $("minRating").value = String(view.minRating);
    $("hideWatched").checked = view.hideWatched;
    $("slider").hidden = !prof;
    $("ratingsWeight").value = String(view.ratingsWeight);
  }

  /** Any year, this year, the last 5 years, each decade with titles in it (newest first), or a range. */
  function yearChoices() {
    const now = thisYear();
    const decades = [...new Set(catalogue.pool.map((x) => parseInt(x.year, 10)).filter((y) => y > 1800).map((y) => y - (y % 10)))].sort((a, b) => b - a);
    return [["", "Any year"], ["recent:1", "This year (" + now + ")"], ["recent:5", "Last 5 years"], ...decades.map((d) => ["decade:" + d, d + "s"]), ["custom", "Pick years..."]];
  }

  function watchedBy(prof, it) {
    if (!prof) return 0;
    return (prof.watched && prof.watched[it.key]) || (prof.watchedTitles && prof.watchedTitles[it.normTitle]) || 0;
  }

  /** The IMDb and Rotten Tomatoes sorts list only titles with that score (not during a search). */
  const scoreSortOn = () => !searchItems && (view.sort === "rating" || view.sort === "rt");

  function bestRating(it) {
    const s = scores.get(it.key);
    return s && s.imdb != null ? s.imdb : it.tmdbVote;
  }

  /** all: every title the filters let through, whatever the sort, unsorted (for Surprise me). */
  function filtered(all) {
    const prof = profiles[view.profileId];
    const source = searchItems || (view.listOnly ? savedItems() : catalogue.pool);
    const years = C.yearBounds(view.years, view.yearFrom, view.yearTo, thisYear());
    const byScore = scoreSortOn() && !all;
    const unchecked = [];
    const out = [];
    for (const it of source) {
      if (!C.yearIn(it.year, years)) continue;
      if (view.service && !(it.services || []).includes(Number(view.service))) continue;
      if (view.kind && it.kind !== view.kind) continue;
      if (view.genre && !it.genres.includes(view.genre)) continue;
      if (view.lang && !it.languages.includes(view.lang)) continue;
      if (view.mood && !C.moodMatches(view.mood, it)) continue;
      // sorting by IMDb or Rotten Tomatoes shows only titles with that score: ones not looked up
      // yet wait in "unchecked" for checkScores, and ones found without it are left out
      const known = scores.get(it.key);
      if (byScore) {
        if (!known) {
          // not held to the minimum rating yet: its IMDb rating may pass where TMDB's does not
          if (!(view.hideWatched && watchedBy(prof, it))) unchecked.push(it);
          continue;
        }
        if (view.sort === "rating" && known.imdb == null) continue;
        if (view.sort === "rt" && known.rt == null) continue;
      }
      const r = bestRating(it);
      if (view.minRating && (r == null || r < view.minRating)) continue;
      if (view.hideWatched && !searchItems && watchedBy(prof, it)) continue;
      // a title the profile has watched gets no match score: the % is a guess for unseen titles
      const seen = watchedBy(prof, it);
      const m = !prof ? { pct: 0, rec: false, why: "" } : seen ? { pct: 0, rec: false, why: "", watched: seen } : C.personalMatch(prof, it, it.key);
      // watched titles (shown when "Hide watched" is off) sort below everything unseen
      out.push({ it, r, m, s: m.watched ? -1 : C.rankScore(m.pct / 100, r, m.rec, view.ratingsWeight) });
    }
    out.unchecked = unchecked;
    if (searchItems || all) return out; // keep TMDB's relevance order for searches
    if (view.listOnly && view.sort === "saved") return out; // newest saved first, as savedItems lists them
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
      const heart = el("button", { type: "button", class: "heart", "data-key": x.it.key, onclick: () => heartClicked(x.it) });
      paintHeart(heart, x.it);
      box.append(el("div", { class: "card-wrap" }, card, heart));
      if (!scores.has(x.it.key) && settings.omdbKey && settings.tmdbKey) cardObserver.observe(card);
    }
    // with the Service filter on, the count is of that service's titles: name it alone
    const where = catalogue.region ? " on " + (view.service ? serviceName(Number(view.service)) : servicesLabel()) + " (" + catalogue.region + ")" : "";
    if (searchItems) $("summary").textContent = list.length + " results for “" + $("search").value.trim() + "”";
    else if (view.listOnly) {
      const n = Object.keys(watchlist).length;
      $("summary").textContent = n === list.length ? n + " saved title" + (n === 1 ? "" : "s") : list.length + " of " + n + " saved titles";
      if (!n) box.append(el("p", { class: "muted empty", text: "Nothing saved yet. Tap the heart on any title to keep it here for later." }));
      else if (!list.length) box.append(el("p", { class: "muted empty", text: "None of your saved titles match these filters." }));
    } else $("summary").textContent = list.length.toLocaleString() + " titles" + where;
    $("more").hidden = list.length <= shown.length;
    lastUnchecked = list.unchecked || [];
    updateCheckButton(list.length);
    updateFilterButtons();
    // too few titles with the score to fill a page: look some up without being asked, within a budget
    if (scoreSortOn() && list.length < PAGE && lastUnchecked.length && autoBatchesLeft() > 0 && !checking) checkScores(true);
  }

  // ---------- checking scores for the IMDb and Rotten Tomatoes sorts ----------

  const CHECK_BATCH = 40;
  const AUTO_BATCHES = 3; // at most 120 lookups a sort or filter change makes on its own
  let lastUnchecked = [];
  let checking = false;
  let checkStopped = ""; // "limit" or "auth": the OMDb key hit its daily limit or was refused
  let autoContext = "";
  let autoBatches = 0;

  function autoBatchesLeft() {
    const context = [view.sort, view.service, view.mood, view.genre, view.lang, view.kind, view.years, view.yearFrom, view.yearTo, view.minRating, view.hideWatched, view.listOnly, view.profileId].join("|");
    if (context !== autoContext) {
      autoContext = context;
      autoBatches = 0;
    }
    return settings.omdbKey && settings.tmdbKey && !checkStopped ? AUTO_BATCHES - autoBatches : 0;
  }

  function updateCheckButton() {
    const b = $("checkMore");
    const n = lastUnchecked.length;
    const which = view.sort === "rt" ? "a Rotten Tomatoes score" : "an IMDb rating";
    const note = $("checkNote");
    if (!scoreSortOn() || !n) {
      b.hidden = true;
      note.hidden = !scoreSortOn() || !!n;
      note.textContent = "Every title here has been checked for " + which + ".";
      if (scoreSortOn() && !settings.omdbKey) note.textContent = "Add your OMDb key in Settings to sort by IMDb or Rotten Tomatoes.";
      return;
    }
    note.hidden = false;
    note.textContent = n.toLocaleString() + " more title" + (n === 1 ? " has" : "s have") + " not been checked for " + which + " yet." + (checkStopped === "limit" ? " The OMDb key's daily limit was reached; try again tomorrow." : checkStopped ? " The OMDb key was refused; check it in Settings." : "");
    if (!settings.omdbKey) note.textContent = "Add your OMDb key in Settings to sort by IMDb or Rotten Tomatoes.";
    b.hidden = !settings.omdbKey || !settings.tmdbKey || checkStopped;
    b.disabled = checking;
    b.textContent = checking ? "Checking scores..." : "Check " + Math.min(CHECK_BATCH, n) + " more titles";
  }

  /**
   * Looks up scores for the most popular titles not checked yet (under the filters as set), then
   * re-sorts so the ones with the score take their place. auto: started by the page, not a click.
   */
  async function checkScores(auto) {
    if (checking || !lastUnchecked.length || !settings.omdbKey || !settings.tmdbKey) return;
    if (auto) autoBatches++;
    // taken before the button is disabled: Chrome moves focus off a disabled button
    const focusOnButton = document.activeElement === $("checkMore");
    checking = true;
    updateCheckButton();
    const batch = lastUnchecked.slice().sort((a, b) => b.popularity - a.popularity || (a.key < b.key ? -1 : 1)).slice(0, CHECK_BATCH);
    const queue = batch.map((it) => it.key);
    let failed = 0;
    const worker = async () => {
      while (queue.length && !checkStopped) {
        const r = await fillScores(queue.shift());
        if (r === "limit" || r === "auth") checkStopped = r;
        else if (r === "error") failed++;
      }
    };
    try {
      await Promise.all(Array.from({ length: 6 }, worker));
    } finally {
      checking = false;
    }
    // half the lookups or more failed (network down, OMDb busy): the next batch would retry the
    // same titles, so stop checking on its own and leave it to the button
    if (failed && failed * 2 >= batch.length) autoBatches = AUTO_BATCHES;
    if (!scoreSortOn()) return updateCheckButton();
    rankContext = ""; // the new titles take their places by score
    renderList();
    if (focusOnButton && (document.activeElement === $("checkMore") || document.activeElement === document.body)) ($("checkMore").hidden ? $("sort") : $("checkMore")).focus();
  }

  const filtersOn = () => !!(view.service || view.mood || view.genre || view.lang || view.kind || view.minRating || C.yearBounds(view.years, view.yearFrom, view.yearTo, thisYear()));

  /** In My list, a title taken off the list leaves it: keep focus on the next heart, or the list button. */
  async function heartClicked(it) {
    const leaving = view.listOnly && !searchItems && isSaved(it);
    let next = null;
    if (leaving) {
      const hearts = [...$("list").querySelectorAll(".heart")];
      const i = hearts.findIndex((h) => h.dataset.key === it.key);
      next = (hearts[i + 1] || hearts[i - 1] || null) && (hearts[i + 1] || hearts[i - 1]).dataset.key;
    }
    await toggleSaved(it);
    if (leaving) {
      renderList();
      const h = next && $("list").querySelector('.heart[data-key="' + CSS.escape(next) + '"]');
      (h || $("myList")).focus();
    }
  }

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
      const stop = e && (e.code === "limit" || e.code === "auth");
      if (stop && !warnedLimit) {
        warnedLimit = true;
        notice([e.message + ". ", settingsLink()], "warn");
      }
      return stop ? e.code : "error"; // not stored, so it can try again later
    } finally {
      filling.delete(key);
    }
    // Redraw only this card's pills; re-sorting while scrolling would make cards jump.
    const card = $("list").querySelector('.card[data-key="' + CSS.escape(key) + '"] .pills');
    const it = (searchItems && searchItems.find((x) => x.key === key)) || catalogue.byKey.get(key) || (view.listOnly && savedItems().find((x) => x.key === key));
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
    if (view.listOnly) setListOnly(false, true);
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
    // a title taken off My list from its details has left the list: go back to the My list button
    const back = lastFocus && lastFocus.isConnected && lastFocus !== document.body ? lastFocus : $("list").querySelector('.card[data-key="' + CSS.escape(lastKey) + '"]') || (view.listOnly ? $("myList") : $("search"));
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
      // every title the filters let through, also under the IMDb and RT sorts, which list only
      // the titles already checked
      list = filtered(true).filter((x) => !x.m.watched && x.it.onService);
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
      notice(view.listOnly ? "Nothing in My list to suggest with these filters: it needs a title on your services you have not watched." : "Nothing to suggest with these filters. Clear some filters and try again.", "info");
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
          (() => {
            const b = el("button", { type: "button", class: "btn quiet save-btn", "data-key": it.key, onclick: () => toggleSaved(it).then(() => !view.listOnly || renderList()) });
            paintHeart(b, it);
            return b;
          })(),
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

  /** Switches between everything on your services and My list. quiet: no re-render (the caller does it). */
  function setListOnly(on, quiet) {
    view.listOnly = on;
    if (!on && view.sort === "saved") view.sort = outsideSort === "match" && !profiles[view.profileId] ? "popular" : outsideSort;
    view.limit = PAGE;
    updateListButton();
    if (quiet) return renderControls();
    if (on) {
      $("search").value = "";
      searchItems = null;
    }
    renderControls();
    renderList();
  }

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
    updateListButton();
    renderControls();
    renderList();
    onFilter("sort", "sort");
    onFilter("service", "service");
    onFilter("mood", "mood");
    onFilter("genre", "genre");
    onFilter("lang", "lang");
    onFilter("kind", "kind");
    onFilter("years", "years");
    $("years").addEventListener("change", () => {
      $("year-range").hidden = view.years !== "custom";
      if (view.years === "custom") $("yearFrom").focus();
    });
    for (const id of ["yearFrom", "yearTo"])
      $(id).addEventListener("change", (e) => {
        const y = parseInt(e.target.value, 10);
        view[id] = y >= 1900 && y <= 2100 ? String(y) : ""; // the boxes' own min and max
        e.target.value = view[id];
        view.limit = PAGE;
        renderList();
      });
    $("myList").addEventListener("click", () => setListOnly(!view.listOnly));
    onFilter("minRating", "minRating", (t) => parseFloat(t.value) || 0);
    onFilter("hideWatched", "hideWatched", (t) => t.checked);
    onFilter("ratingsWeight", "ratingsWeight", (t) => parseInt(t.value, 10) || 0);
    $("resort").addEventListener("click", () => {
      rankContext = ""; // work every sort value out again with the scores loaded so far
      renderList();
      $("sort").focus(); // the button hides itself; keep keyboard focus on something visible
    });
    $("clearFilters").addEventListener("click", () => {
      Object.assign(view, { service: "", mood: "", genre: "", lang: "", kind: "", years: "", yearFrom: "", yearTo: "", minRating: 0, limit: PAGE });
      renderControls();
      renderList();
      $("sort").focus();
    });
    $("surprise").addEventListener("click", surprise);
    $("checkMore").addEventListener("click", () => checkScores(false));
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
      if (view.listOnly) setListOnly(false, true);
      runSearch("");
    });
    $("detail-backdrop").addEventListener("click", closeDetail);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("detail").hidden) closeDetail();
      else trapFocus(e);
    });
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area === "local" && changes.watchlist && !(changes.settings || changes.profiles || changes.catalogue)) {
        // saved or removed in another Couchwise tab; our own saves are already on screen
        const json = stable(changes.watchlist.newValue || {});
        const mine = ownWrites.indexOf(json);
        if (mine >= 0) return void ownWrites.splice(0, mine + 1); // our own write, already on screen
        const next = cleanWatchlist(changes.watchlist.newValue);
        if (stable(next) === stable(watchlist)) return;
        watchlist = next;
        updateListButton();
        renderList();
        return;
      }
      if (area !== "local" || !(changes.settings || changes.profiles || changes.catalogue)) return;
      const oldOmdbKey = settings.omdbKey;
      await loadState();
      if (settings.omdbKey !== oldOmdbKey) {
        // a new OMDb key: checking scores may work again
        checkStopped = "";
        warnedLimit = false;
      }
      renderControls();
      renderList();
      if (changes.settings || changes.catalogue) ensureCatalogue().then(() => {
        renderControls();
        renderList();
      });
    });
    await ensureCatalogue();
    await refreshWatchlist();
    renderControls();
    renderList();
    await checkSetup();
  }

  init().catch((e) => notice("Something went wrong: " + ((e && e.message) || e), "error"));
})();
