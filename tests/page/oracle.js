// Works out, from the fixture alone, which titles the Couchwise page should list and in
// which order for a given set of filters. Written separately from app.js on purpose: the
// sweep compares the page against this, so a filter or sort bug shows up as a difference.
"use strict";
const path = require("node:path");
const C = require(path.join(__dirname, "..", "..", "extension", "src", "lib", "core.js"));
const { titlesOn, NETFLIX } = require("./fixture.js");

// Written out by hand rather than asked of core.js, so a wrong language name (or "xx" listed
// as a language) shows up as a difference instead of being agreed with.
const LANGUAGE = { en: "English", ko: "Korean", hi: "Hindi", es: "Spanish", xx: "" };

function languageOf(t) {
  if (!(t.lang in LANGUAGE)) throw new Error("oracle: no name written down for language " + t.lang);
  return LANGUAGE[t.lang];
}

function moodsOf(t) {
  return Array.isArray(t.moods) ? t.moods.map((x) => C.MOOD_NAMES[x]) : undefined;
}

/**
 * view: {sort, service, mood, genre, lang, kind, minRating, hideWatched, ratingsWeight}
 * profile: a fixture profile or null. scored: true when every title's scores are loaded.
 * services: the services ticked in settings (Netflix if left out).
 */
function expected(view, profile, scored, services) {
  const out = [];
  for (const t of titlesOn(services || [NETFLIX])) {
    if (view.service && !t.services.includes(Number(view.service))) continue;
    const kind = t.type === "tv" ? "series" : "movie";
    const languages = languageOf(t) ? [languageOf(t)] : [];
    const item = { genres: t.genres, languages, kind, moods: moodsOf(t) };
    if (view.kind && kind !== view.kind) continue;
    if (view.genre && !t.genres.includes(view.genre)) continue;
    if (view.lang && !languages.includes(view.lang)) continue;
    if (view.mood && !C.moodMatches(view.mood, item)) continue;
    const imdb = scored && t.imdbID ? t.imdb : null;
    const rt = scored && t.imdbID ? t.rt : null;
    const tmdb = t.votes >= 20 ? t.vote : null;
    const r = imdb != null ? imdb : tmdb;
    if (view.minRating && (r == null || r < view.minRating)) continue;
    if (scored && view.sort === "rating" && imdb == null) continue;
    if (scored && view.sort === "rt" && rt == null) continue;
    const seen = profile ? profile.watched[t.key] || profile.watchedTitles[C.norm(t.name)] || 0 : 0;
    if (view.hideWatched && seen) continue;
    let s = 0;
    if (profile && !seen) {
      const rec = profile.recs.find((x) => x.key === t.key);
      const pct = rec ? Math.round(60 + 40 * Math.sqrt(rec.score)) : Math.round(65 * C.affinity(profile.taste, item));
      s = C.rankScore(pct / 100, r, !!rec, view.ratingsWeight);
    } else if (seen) s = -1;
    const v = { match: s, rating: r ?? -1, rt: rt ?? -1, popular: t.popularity, newest: Number(t.year) || 0 }[view.sort];
    out.push({ key: t.key, v, p: t.popularity });
  }
  out.sort((a, b) => b.v - a.v || b.p - a.p || (a.key < b.key ? -1 : 1));
  return out.map((x) => x.key);
}

module.exports = { expected, languageOf };
