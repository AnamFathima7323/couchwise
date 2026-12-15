// Every feature of the Couchwise page, driven through the real page in a fake browser:
// first-run states, catalogue loading, controls, cards, Show more, search, the details
// panel, episode ratings, notices and saved choices.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");

const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };
const DAY = 86400000;
const T = (i) => F.TITLES[i];

function open(storage, routeOpts) {
  return H.open("app.html", { storage, routes: F.routes(routeOpts) });
}
const ready = (extra) => ({ settings: SETTINGS, catalogue: F.storedCatalogue(), ...(extra || {}) });

test("first run without keys: a welcome, no list, no network", async () => {
  const p = await open({});
  assert.match(p.text("notice"), /Welcome to Couchwise\. Add your two free keys/);
  assert.equal(p.keys().length, 0);
  assert.equal(p.fetch.calls.length, 0);
  assert.deepEqual(p.errors, []);
});

test("a TMDB key alone: titles show, the OMDb key is asked for, no scores are fetched", async () => {
  const p = await open(ready({ settings: { ...SETTINGS, omdbKey: "" } }));
  assert.equal(p.keys().length, 60);
  assert.match(p.text("notice"), /Add your OMDb key/);
  assert.equal(p.observedCount(), 0, "cards are not watched for scores without an OMDb key");
  assert.deepEqual(p.errors, []);
});

test("an old, other-country or old-format catalogue is downloaded again, with moods", async () => {
  for (const stale of [{ ...F.storedCatalogue(), at: Date.now() - 4 * DAY }, { ...F.storedCatalogue(), region: "GB" }, { ...F.storedCatalogue(), v: 1 }]) {
    const log = [];
    const p = await open(ready({ catalogue: stale }), { log });
    assert.ok(log.some((u) => u.includes("/discover/tv")), "downloaded");
    assert.ok(log.some((u) => u.includes("with_keywords")), "mood searches ran");
    const { catalogue } = await p.storage.get("catalogue");
    assert.equal(catalogue.v, 3);
    assert.deepEqual(catalogue.services, [F.NETFLIX]);
    assert.equal(catalogue.region, F.REGION);
    assert.equal(catalogue.items.length, F.COUNT);
    assert.ok(catalogue.items.some((i) => i.m && i.m.length), "items carry moods");
    assert.match(p.text("summary"), new RegExp("^" + F.COUNT + " titles on Netflix \\(AE\\)$"));
    assert.ok(p.$("notice").hidden || !/error/.test(p.$("notice").className));
    assert.deepEqual(p.errors, []);
  }
});

test("a fresh catalogue is not downloaded again", async () => {
  const log = [];
  await open(ready(), { log });
  assert.ok(!log.some((u) => u.includes("/discover/")));
});

test("a failed download keeps the old list, or says so when there is none", async () => {
  const old = { ...F.storedCatalogue(), at: Date.now() - 4 * DAY };
  let p = await open(ready({ catalogue: old }), { fail: { "/discover/": 500 } });
  assert.match(p.text("notice"), /Could not refresh the catalogue/);
  assert.equal(p.keys().length, 60);
  p = await open({ settings: SETTINGS }, { fail: { "/discover/": 500 } });
  assert.match(p.text("notice"), /Could not load the catalogue/);
  assert.match(p.$("notice").className, /error/);
  assert.equal(p.keys().length, 0);
});

test("controls: sorts, moods, genres and languages, with no 'xx' language", async () => {
  let p = await open(ready());
  assert.deepEqual(p.optionLabels("sort"), ["IMDb rating", "Rotten Tomatoes", "Popular now", "Newest"]);
  assert.equal(p.$("sort").value, "popular", "Popular now is the default without a profile: the whole list");
  assert.deepEqual(p.options("mood"), ["", "Light and funny", "Romantic", "Tense and gripping", "Emotional", "Mind-bending", "Real stories", "Comfort watch"]);
  const genres = p.options("genre").slice(1);
  assert.deepEqual(genres, [...genres].sort(), "genres A to Z");
  const langs = p.options("lang");
  assert.equal(langs[0], "", "Any language first");
  assert.ok(!langs.slice(1).some((l) => !l || l === "xx"));
  assert.ok(langs.includes("Korean") && langs.includes("Hindi"));
  assert.ok(p.$("slider").hidden, "no taste slider without a profile");
  assert.match(p.text("notice"), /import a Netflix profile/);

  p = await open(ready({ profiles: F.PROFILES }));
  assert.equal(p.optionLabels("sort")[0], "Best for Home", "a profile adds its own sort first");
  assert.equal(p.$("sort").value, "match");
  assert.equal(p.$("slider").hidden, false);
  assert.deepEqual([...p.$("profiles").querySelectorAll("button")].map((b) => b.textContent).sort(), ["Home", "Me"]);
});

test("cards: title, year, type and language; TMDB rating until scores load; IMDb and RT after", async () => {
  const p = await open(ready());
  await p.choose("sort", "popular");
  const first = F.TITLES.find((t) => t.votes >= 20); // the most popular title with enough TMDB votes
  const card = p.card(first.key);
  assert.equal(card.querySelector(".card-title").textContent, first.name);
  assert.equal(card.querySelector(".card-body .muted").textContent, [first.year, first.type === "tv" ? "Show" : "Film", require("./oracle.js").languageOf(first)].filter(Boolean).join(" · "));
  assert.match(p.pills(first.key)[0], /^TMDB \d\.\d$/);
  const few = F.TITLES.find((t) => t.votes < 20 && p.keys().includes(t.key));
  assert.ok(!p.pills(few.key).some((x) => x.startsWith("TMDB")), "a handful of TMDB votes is not shown");
  const silent = F.TITLES.find((t) => t.lang === "xx" && p.keys().includes(t.key));
  assert.ok(!/xx/.test(p.card(silent.key).querySelector(".card-body .muted").textContent), "no 'xx' on a card");
  const img = card.querySelector("img");
  assert.equal(img.getAttribute("src"), "https://image.tmdb.org/t/p/w185" + first.poster);

  await p.scrollAll();
  const withBoth = F.TITLES.find((t) => t.imdbID && t.imdb != null && t.rt != null && p.keys().includes(t.key));
  assert.deepEqual(p.pills(withBoth.key).slice(0, 2), ["IMDb " + withBoth.imdb.toFixed(1), "RT " + withBoth.rt + "%"]);
  const noImdb = F.TITLES.find((t) => !t.imdbID && t.votes >= 20 && p.keys().includes(t.key));
  assert.match(p.pills(noImdb.key)[0], /^TMDB /, "no IMDb entry: the TMDB rating stays");
  assert.deepEqual(p.errors, []);
});

test("titles with quotes and accents render as text and still update", async () => {
  const p = await open(ready());
  await p.choose("sort", "popular");
  const odd = T(7);
  assert.equal(p.card(odd.key).querySelector(".card-title").textContent, odd.name);
  await p.scrollAll();
  assert.ok(p.pills(odd.key).length);
  assert.deepEqual(p.errors, []);
});

test("Show more adds the next 60 and disappears at the end", async () => {
  const p = await open(ready());
  await p.choose("sort", "popular");
  assert.equal(p.keys().length, 60);
  assert.equal(p.$("more").hidden, false);
  await p.click(p.$("more"));
  assert.equal(p.keys().length, F.COUNT);
  assert.equal(p.$("more").hidden, true);
  await p.choose("mood", "Romantic");
  assert.ok(p.keys().length <= 60, "a filter change starts from the first page again");
});

test("profiles: watched badges, picks with reasons, match scores, switching and Hide watched", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  const me = [...p.$("profiles").querySelectorAll("button")].find((b) => b.textContent === "Me");
  await p.click(me);
  await p.choose("hideWatched", false);
  await p.choose("sort", "popular");
  await p.click(p.$("more"));
  const show = T(1); // a show Me watched 12 episodes of
  assert.ok(p.pills(show.key).includes("Watched · 12 eps"));
  assert.ok(!p.pills(show.key).some((x) => /% match/.test(x)), "no match score on a watched title");
  assert.ok(p.pills(T(4).key).includes("Watched"), "a film is just Watched");
  assert.ok(p.pills(T(30).key).includes("Not for you"), "a thumbs-down");
  assert.ok(p.pills(T(36).key).includes("Watched"), "matched by title when the key differs");
  const pick = T(5);
  assert.match(p.pills(pick.key).find((x) => /match/.test(x)), /^\d+% match$/);
  assert.equal(p.card(pick.key).querySelector(".why").textContent, "Because you watched Title 1 and Title 9");
  await p.choose("hideWatched", true);
  for (const i of [1, 4, 9, 16, 25, 30, 36]) assert.ok(!p.keys().includes(T(i).key), "Hide watched hides " + T(i).name);
  // the choice of profile, sort and Hide watched is remembered
  const { appView } = await p.storage.get("appView");
  assert.deepEqual({ profileId: appView.profileId, sort: appView.sort, hideWatched: appView.hideWatched }, { profileId: "me", sort: "popular", hideWatched: true });
  const again = await H.open("app.html", { storage: p.storage.data, routes: F.routes() });
  assert.equal(again.$("sort").value, "popular");
  assert.equal(again.$("hideWatched").checked, true);
  assert.equal([...again.$("profiles").querySelectorAll("button")].find((b) => b.getAttribute("aria-pressed") === "true").textContent, "Me");
});

test("the taste slider changes the picks order and is remembered", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  await p.choose("ratingsWeight", 0);
  const taste = p.keys();
  await p.choose("ratingsWeight", 100);
  assert.notDeepEqual(p.keys(), taste);
  assert.equal((await p.storage.get("appView")).appView.ratingsWeight, 100);
});

test("an OMDb limit is reported once, and titles stay", async () => {
  const p = await open(ready({ omdbBudget: { day: new Date().toISOString().slice(0, 10), used: 99999 } }));
  await p.scrollAll();
  assert.match(p.text("notice"), /OMDb lookups are used up/);
  const before = p.text("notice");
  await p.choose("mood", "Emotional");
  await p.scrollAll();
  assert.equal(p.text("notice"), before);
  assert.ok(p.keys().length > 0);
});

test("search: catalogue matches, titles not on your services, filters, clearing, failures", async () => {
  const p = await open(ready());
  p.$("search").value = "Title 1";
  await p.submit("search-form");
  assert.match(p.text("summary"), /^\d+ results for “Title 1”$/);
  assert.ok(p.keys().includes(T(1).key) && p.keys().includes(T(10).key));
  assert.ok(!p.keys().some((k) => k.startsWith("person")), "people are left out");

  p.$("search").value = "outside";
  await p.submit("search-form");
  assert.deepEqual(p.keys(), ["movie:9001"]);
  assert.ok(p.pills("movie:9001").includes("Not on your services"));
  await p.choose("kind", "series");
  assert.deepEqual(p.keys(), [], "filters apply to search results");
  await p.choose("kind", "");

  await p.click(p.$("home"));
  assert.equal(p.$("search").value, "");
  assert.match(p.text("summary"), /titles on Netflix/);

  const bad = await open(ready(), { fail: { "/search/multi": 500 } });
  bad.$("search").value = "anything";
  await bad.submit("search-form");
  assert.match(bad.text("notice"), /Search failed/);
  assert.match(bad.text("summary"), /titles on Netflix/, "the list comes back after a failed search");
});

test("details: scores, links, moods, profiles, tags, more ratings and episodes", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  await p.choose("hideWatched", false);
  await p.choose("sort", "popular");
  const show = T(3); // a Korean show with IMDb and Rotten Tomatoes scores
  await p.click(p.card(show.key));
  await p.settle(120);
  const d = p.$("detail");
  assert.equal(d.hidden, false);
  assert.equal(d.querySelector("h2").textContent, show.name);
  const links = [...d.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
  assert.ok(links.some(([t, h]) => t === "Watch on Netflix" && h === "https://www.netflix.com/search?q=" + encodeURIComponent(show.name)));
  assert.ok(links.some(([t, h]) => t === "TMDB page" && h === "https://www.themoviedb.org/tv/" + show.id));
  assert.ok(links.some(([, h]) => h === "https://www.imdb.com/title/" + show.imdbID + "/"));
  assert.ok(links.some(([, h]) => h.startsWith("https://www.rottentomatoes.com/search?search=")));
  assert.ok(["MyDramaList", "Naver", "Watcha Pedia"].every((s) => links.some(([t]) => t === s)), "Korean title: Korean rating sites");
  const text = d.textContent;
  assert.match(text, new RegExp("IMDb" + (show.imdb != null ? show.imdb.toFixed(1) : "n/a")));
  assert.match(text, show.rt != null ? new RegExp(show.rt + "%") : /n\/a/);
  assert.match(text, /Mood: /);
  assert.match(text, /Me: /);
  assert.match(text, /Home: /);
  assert.match(text, /Overview of /);
  assert.ok([...d.querySelectorAll(".chip")].some((c) => c.textContent === "tag one"));
  // episodes: season 1 all IMDb, season 2 mostly blank with one TMDB rating underlined
  const rows = [...d.querySelectorAll(".season")];
  assert.equal(rows.length, 2);
  assert.equal(rows[0].querySelectorAll(".cell").length, 6);
  assert.equal(rows[1].querySelectorAll(".cell").length, 8);
  assert.ok(d.querySelector(".cell.tmdb"), "a TMDB-filled episode is marked");
  assert.match(text, /Best rated episode: S\d+E\d+/);
  assert.match(text, /Underlined numbers are TMDB viewer ratings/);
  assert.doesNotMatch(text, /Most episodes show/, "most episodes here have a rating, so no blank-episodes note");
  assert.deepEqual(p.errors, []);

  // Escape closes and puts focus back on the card
  await p.key("Escape");
  assert.equal(d.hidden, true);
  assert.equal(p.document.activeElement.dataset.key, show.key);
  // the backdrop closes it too
  await p.click(p.card(show.key));
  await p.click(p.$("detail-backdrop"));
  assert.equal(d.hidden, true);
});

test("details: a watched show, a thumbs-down, no IMDb entry, a film, Metacritic and awards", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  const me = [...p.$("profiles").querySelectorAll("button")].find((b) => b.textContent === "Me");
  await p.click(me);
  await p.choose("hideWatched", false);
  await p.choose("sort", "popular");
  await p.click(p.$("more"));
  const openOne = async (t) => {
    await p.click(p.card(t.key));
    await p.settle(120);
    return p.$("detail").textContent;
  };
  assert.match(await openOne(T(1)), /Me: watched 12 episodes/);
  assert.match(await openOne(T(30)), /Me: rated it thumbs down/);
  const noImdb = F.TITLES.find((t) => !t.imdbID);
  assert.match(await openOne(noImdb), /No IMDb entry found/);
  const film = F.TITLES.find((t) => t.type === "movie" && t.imdbID && t.metacritic != null && t.i % 6 === 0);
  assert.ok(film, "the fixture has a film with Metacritic and awards");
  const text = await openOne(film);
  assert.match(text, /Metacritic/);
  assert.match(text, /Awards: Won 2 awards/);
  assert.ok(!p.$("detail").querySelector(".season"), "no episode grid for a film");
  assert.deepEqual(p.errors, []);
});

test("details: failed lookups show a message instead of breaking", async () => {
  const p = await open(ready(), { fail: { "^/3/(tv|movie)/\\d+\\?": 500, "omdbapi": 500 } });
  await p.choose("sort", "popular");
  await p.click(p.card(T(1).key));
  await p.settle(120);
  const text = p.$("detail").textContent;
  assert.match(text, /Details: /);
  assert.match(text, /Scores could not be looked up/, "a failed lookup is not reported as a missing IMDb entry");
  assert.ok(!/No IMDb entry/.test(text));
  assert.equal(p.$("detail").hidden, false);
});

test("notices for expired and old profiles", async () => {
  const old = { ...F.PROFILES.me, builtAt: Date.now() - 150 * DAY };
  const due = { ...F.PROFILES.home, builtAt: Date.now() - 110 * DAY };
  const p = await open(ready({ profiles: { me: old, home: due }, "history:me": { name: "Me", rows: [], ratings: [] } }));
  const { profiles } = await p.storage.get("profiles");
  assert.ok(!profiles.me, "profiles past the six-month limit are deleted on open");
  assert.match(p.text("notice"), /Picks for Me expired after six months/);
  assert.match(p.text("notice"), /Picks for Home are a few months old/);
});

test("the page follows changes saved on the settings page", async () => {
  const p = await open(ready());
  assert.equal(p.$("slider").hidden, true);
  await p.storage.set({ profiles: F.PROFILES });
  await p.storageChanged({ profiles: { newValue: F.PROFILES } });
  assert.equal(p.$("slider").hidden, false);
  assert.equal(p.$("profiles").querySelectorAll("button").length, 2);
  assert.deepEqual(p.errors, []);
});

test("details: a note under the episode grid when most episodes have no rating", async () => {
  const p = await open(ready(), { blankEpisodes: true });
  await p.choose("sort", "popular");
  await p.click(p.card(T(3).key));
  await p.settle(120);
  const d = p.$("detail");
  const cells = [...d.querySelectorAll(".cell")];
  assert.equal(cells.length, 14);
  assert.ok(cells.filter((c) => c.textContent === "-").length * 2 > cells.length, "most cells are blank");
  assert.match(d.textContent, /Most episodes show "-" because too few people have rated them/);
  assert.deepEqual(p.errors, []);
});

test("details: failed episode lookups show a message under the scores", async () => {
  const p = await open(ready(), { fail: { "Season=": 500 } });
  await p.choose("sort", "popular");
  await p.click(p.card(T(3).key));
  await p.settle(200);
  const d = p.$("detail");
  assert.match(d.querySelector(".episodes").textContent, /^Episode ratings: Service busy/);
  assert.match(d.querySelector(".scores").textContent, /IMDb/, "the title's own scores still show");
  assert.deepEqual(p.errors, []);
});

test("scores looked up on an earlier visit sort the list from the start", async () => {
  const O = require("./oracle.js");
  const first = await open(ready());
  await first.choose("hideWatched", false);
  await first.choose("sort", "popular");
  await first.scrollAll();
  await first.click(first.$("more"));
  await first.scrollAll();
  const log = [];
  const p = await H.open("app.html", { storage: first.storage.data, routes: F.routes({ log }) });
  assert.deepEqual(p.errors, []);
  for (const sort of ["rating", "rt"]) {
    await p.choose("sort", sort);
    const want = O.expected({ sort, mood: "", genre: "", lang: "", kind: "", minRating: 0, hideWatched: true }, null, true);
    assert.deepEqual(p.keys(), want.slice(0, 60), sort + ": sorted by the cached scores, titles without one left out");
    assert.equal(p.text("summary"), want.length + " titles on Netflix (" + F.REGION + ")");
  }
  assert.ok(!log.some((u) => u.includes("omdbapi")), "no OMDb lookups needed");
  assert.equal(p.observedCount(), 0, "no card waits for scores");
  const pick = F.TITLES.find((t) => t.imdbID && t.imdb != null && t.rt != null && p.keys().includes(t.key));
  assert.deepEqual(p.pills(pick.key).slice(0, 2), ["IMDb " + pick.imdb.toFixed(1), "RT " + pick.rt + "%"], "cards show the cached scores at once");
});

test("rebuilt picks saved on the settings page re-rank an open page", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  await p.choose("hideWatched", false);
  assert.equal(p.$("sort").value, "match");
  const top = p.keys()[0];
  assert.match(p.pills(top).join(" "), /% match/);
  // the rebuilt profile now lists the old top pick as watched
  const home = { ...F.PROFILES.home, watched: { ...F.PROFILES.home.watched, [top]: 1 } };
  const profiles = { ...F.PROFILES, home };
  await p.storage.set({ profiles });
  await p.storageChanged({ profiles: { newValue: profiles } });
  assert.notEqual(p.keys()[0], top, "a title now watched no longer heads the picks");
  const O = require("./oracle.js");
  const want = O.expected({ sort: "match", mood: "", genre: "", lang: "", kind: "", minRating: 0, hideWatched: false, ratingsWeight: 25 }, home, false);
  assert.deepEqual(p.keys(), want.slice(0, 60), "the order is the rebuilt profile's");
  assert.deepEqual(p.errors, []);
});

test("clearing the cache on the settings page loads the catalogue again on an open page", async () => {
  const log = [];
  const p = await open(ready(), { log });
  assert.equal(p.keys().length, 60);
  await p.storage.remove("catalogue");
  await p.storageChanged({ catalogue: { oldValue: {} } });
  await p.settle(200);
  assert.ok(log.some((u) => u.includes("/discover/")), "downloaded again");
  assert.equal(p.text("summary"), F.COUNT + " titles on Netflix (" + F.REGION + ")");
  assert.equal(p.keys().length, 60);
  assert.deepEqual(p.errors, []);
});

test("Re-sort appears when new scores arrive on a score sort, and sorts by them", async () => {
  const O = require("./oracle.js");
  const p = await open(ready({ profiles: F.PROFILES }));
  assert.equal(p.$("sort").value, "match");
  const on = [...p.$("profiles").querySelectorAll("button")].find((b) => b.classList.contains("on")).textContent;
  const prof = Object.values(F.PROFILES).find((x) => x.name === on);
  assert.equal(p.$("resort").hidden, true, "nothing to re-sort before any score arrives");
  const before = p.keys();
  await p.scrollAll();
  assert.equal(p.$("resort").hidden, false, "offered once scores arrive");
  assert.deepEqual(p.keys(), before, "arriving scores alone never move cards");
  // load the rest, then re-sort: the list now matches the order with real IMDb ratings
  await p.click(p.$("more"));
  await p.scrollAll();
  await p.click(p.$("resort"));
  const view = { sort: "match", mood: "", genre: "", lang: "", kind: "", minRating: 0, hideWatched: true, ratingsWeight: 25 };
  assert.deepEqual(p.keys(), O.expected(view, prof, O.loadedKeys(p.storage.data)).slice(0, p.keys().length));
  assert.equal(p.$("resort").hidden, true, "gone after re-sorting");
  // not offered on sorts that do not use scores
  const q = await open(ready());
  await q.choose("sort", "popular");
  await q.scrollAll();
  assert.equal(q.$("resort").hidden, true);
  assert.deepEqual(p.errors, []);
});

test("Clear filters resets mood, genre, language, type and rating, and keeps the rest", async () => {
  const p = await open(ready({ profiles: F.PROFILES }));
  assert.equal(p.$("clearFilters").hidden, true, "hidden while no filter is on");
  const all = p.keys();
  await p.choose("sort", "popular");
  await p.choose("hideWatched", false);
  await p.choose("ratingsWeight", 70);
  for (const [id, v] of [["mood", "Emotional"], ["genre", p.options("genre")[1]], ["lang", "Korean"], ["kind", "series"], ["minRating", "7"]]) {
    await p.choose(id, v);
    assert.equal(p.$("clearFilters").hidden, false, id + " on: Clear filters shows");
  }
  await p.click(p.$("clearFilters"));
  for (const id of ["mood", "genre", "lang", "kind"]) assert.equal(p.$(id).value, "", id + " cleared");
  assert.equal(p.$("minRating").value, "0");
  assert.equal(p.$("clearFilters").hidden, true);
  assert.equal(p.$("sort").value, "popular", "sort kept");
  assert.equal(p.$("hideWatched").checked, false, "Hide watched kept");
  assert.equal(p.$("ratingsWeight").value, "70", "slider kept");
  assert.match(p.text("summary"), /^70 titles/, "every title is back");
  assert.ok(all.length > 0);
  assert.deepEqual(p.errors, []);
});
