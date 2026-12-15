// Tries the Couchwise page's filters in combination and checks every result against the
// oracle: which titles show, in what order, the count line and the "Show more" button.
//
//   npm test        a covering set: every sort x mood x type x minimum rating x hide watched,
//                   and every sort x genre x language x hide watched, for each profile
//   npm run sweep   every filter in every combination (much slower)
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");
const O = require("./oracle.js");

const FULL = process.env.COUCHWISE_SWEEP === "full";
const PAGE = 60;
const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };

async function openWith(profiles, services) {
  const settings = services ? { ...SETTINGS, services } : SETTINGS;
  const p = await H.open("app.html", { storage: { settings, catalogue: F.storedCatalogue(0, services), ...(profiles ? { profiles } : {}) }, routes: F.routes() });
  assert.deepEqual(p.errors, [], "page loaded without errors");
  return p;
}

/** Loads every title's scores the way a person would: scroll, Show more, scroll. */
async function loadAllScores(p) {
  await p.choose("hideWatched", false);
  await p.scrollAll();
  while (!p.$("more").hidden) {
    await p.click(p.$("more"));
    await p.scrollAll();
  }
}

/**
 * Sets the controls that differ from the current view, then checks the page. live: scores are
 * not all loaded (the page checks some on its own for the IMDb and RT sorts), so the oracle is
 * told which titles have scores by reading the page's storage.
 */
function checker(p, profile, failures, services, live) {
  const ids = services || [F.NETFLIX];
  const label = ids.length <= 2 ? ids.map((id) => F.NAMES[id]).join(" and ") : ids.length + " services";
  const current = {};
  let checks = 0;
  return {
    get checks() {
      return checks;
    },
    async apply(view) {
      for (const k of ["sort", "service", "mood", "genre", "lang", "kind", "years", "yearFrom", "yearTo", "minRating", "hideWatched", "ratingsWeight"]) {
        if (view[k] === undefined || current[k] === view[k]) continue;
        const e = p.$(k);
        if (e.type === "checkbox") e.checked = view[k];
        else e.value = String(view[k]);
        e.dispatchEvent(new p.window.Event("change", { bubbles: true }));
        current[k] = view[k];
      }
      await H.settle(live ? 40 : 1);
      checks++;
      view = { ...current }; // what the page is set to now, including controls this call left alone
      const want = O.expected(view, profile, live ? O.loadedKeys(p.storage.data) : true, ids);
      const got = p.keys();
      const summary = p.text("summary");
      // with the Service filter on, the summary names that service alone
      const wantSummary = want.length.toLocaleString() + " titles on " + (view.service ? F.NAMES[view.service] : label) + " (" + F.REGION + ")";
      const problems = [];
      if (JSON.stringify(got) !== JSON.stringify(want.slice(0, PAGE))) problems.push(`cards ${got.length} [${got.slice(0, 5)}...] expected ${want.length} [${want.slice(0, 5)}...]`);
      if (summary !== wantSummary) problems.push(`summary "${summary}" expected "${wantSummary}"`);
      if (p.$("more").hidden !== want.length <= PAGE) problems.push("Show more button " + (p.$("more").hidden ? "hidden" : "shown"));
      // what each card shows, checked on its own: the IMDb sort shows IMDb ratings only, the RT
      // sort RT scores only, and no card is under the minimum rating
      for (const k of got) {
        const pills = p.pills(k);
        if (view.sort === "rating" && !pills.some((x) => /^IMDb \d/.test(x))) problems.push(k + " on the IMDb sort has no IMDb rating: " + pills.join("|"));
        if (view.sort === "rt" && !pills.some((x) => /^RT \d+%$/.test(x))) problems.push(k + " on the RT sort has no RT score: " + pills.join("|"));
        const shown = pills.map((x) => /^(?:IMDb|TMDB) (\d+(?:\.\d)?)$/.exec(x)).find(Boolean);
        if (view.minRating && !(shown && Number(shown[1]) >= view.minRating)) problems.push(k + " shows " + (shown ? shown[0] : "no rating") + " under a minimum of " + view.minRating);
      }
      const ordered = got.map((k) => p.pills(k).map((x) => (view.sort === "rating" ? /^IMDb (\S+)/ : /^RT (\d+)%/).exec(x)).find(Boolean)).map((m) => (m ? Number(m[1]) : null));
      if ((view.sort === "rating" || view.sort === "rt") && ordered.some((v, i) => i && v > ordered[i - 1])) problems.push("cards are not in " + view.sort + " order: " + ordered.slice(0, 12).join(","));
      if (p.errors.length) problems.push("page errors: " + p.errors.map((e) => e && e.message).join("; "));
      if (problems.length && failures.length < 15) failures.push(JSON.stringify({ profile: profile && profile.id, ...view }) + ": " + problems.join(", "));
    }
  };
}

function values(p, id) {
  return p.options(id);
}

async function sweep(p, profile, services, live) {
  if (!live) await loadAllScores(p);
  const failures = [];
  const c = checker(p, profile, failures, services, live);
  const sorts = values(p, "sort");
  const svcs = services ? values(p, "service") : [""];
  const moods = values(p, "mood");
  const genres = values(p, "genre");
  const langs = values(p, "lang");
  const kinds = values(p, "kind");
  const mins = values(p, "minRating").map(Number);
  // every Year choice, plus picked ranges: one year, a span, reversed, and open at either end
  const years = [...values(p, "years").filter((v) => v !== "custom").map((v) => ({ years: v, yearFrom: "", yearTo: "" })), ...[["2001", "2001"], ["1995", "2010"], ["2010", "1995"], ["2015", ""], ["", "1999"]].map(([yearFrom, yearTo]) => ({ years: "custom", yearFrom, yearTo }))];
  const hides = [true, false];
  // a sort change clears remembered sort values; start from a different sort so the first
  // one in the loop is computed with every score loaded
  await p.choose("sort", sorts[sorts.length - 1]);
  if (live) {
    // scores load as the IMDb and RT sorts check them: fewer combinations, each read fresh
    for (const sort of sorts) {
      for (const y of years) for (const kind of kinds) for (const minRating of mins) await c.apply({ sort, service: "", mood: "", genre: "", lang: "", kind, minRating, hideWatched: true, ...y });
      for (const mood of moods) for (const genre of genres) await c.apply({ sort, service: "", mood, genre, lang: "", kind: "", minRating: 0, hideWatched: true, ...years[0] });
      for (const lang of langs) for (const hideWatched of hides) await c.apply({ sort, service: "", mood: "", genre: "", lang, kind: "", minRating: 0, hideWatched, ...years[0] });
    }
  } else if (FULL) {
    for (const service of svcs) for (const sort of sorts) for (const mood of moods) for (const genre of genres) for (const lang of langs) for (const kind of kinds) for (const minRating of mins) for (const hideWatched of hides)
      await c.apply({ sort, service, mood, genre, lang, kind, minRating, hideWatched, ...years[0] });
    for (const service of svcs) for (const sort of sorts) for (const y of years) for (const mood of moods) for (const kind of kinds) for (const minRating of mins) for (const hideWatched of hides)
      await c.apply({ sort, service, mood, genre: "", lang: "", kind, minRating, hideWatched, ...y });
  } else {
    for (const service of svcs)
      for (const sort of sorts) {
        for (const mood of moods) for (const kind of kinds) for (const minRating of mins) for (const hideWatched of hides) await c.apply({ sort, service, mood, genre: "", lang: "", kind, minRating, hideWatched });
        for (const genre of genres) for (const lang of langs) for (const hideWatched of hides) await c.apply({ sort, service, mood: "", genre, lang, kind: "", minRating: 0, hideWatched });
        for (const y of years) for (const kind of kinds) for (const hideWatched of hides) await c.apply({ sort, service, mood: "", genre: "", lang: "", kind, minRating: 0, hideWatched, ...y });
        await c.apply(years[0]);
      }
    if (profile)
      for (const ratingsWeight of [0, 25, 50, 75, 100]) for (const mood of moods) for (const hideWatched of hides) await c.apply({ sort: "match", service: "", mood, genre: "", lang: "", kind: "", minRating: 0, hideWatched, ratingsWeight });
  }
  assert.deepEqual(failures, [], `${failures.length ? failures.length + "+" : 0} of ${c.checks} combinations differ from what should show`);
  return c.checks;
}

test("every filter combination, no profile", async (t) => {
  const p = await openWith(null);
  assert.ok(!values(p, "sort").includes("match"), "no 'Best for' sort without a profile");
  const n = await sweep(p, null);
  assert.ok(n > 100);
  t.diagnostic(n + " combinations checked");
});

test("every filter combination, two services (Netflix and Disney Plus)", async (t) => {
  const services = [F.NETFLIX, F.DISNEY];
  const p = await openWith(null, services);
  assert.deepEqual(values(p, "service"), ["", String(F.NETFLIX), String(F.DISNEY)]);
  assert.equal(p.$("service-wrap").hidden, false);
  const n = await sweep(p, null, services);
  assert.ok(n > 100);
  t.diagnostic(n + " combinations checked");
});

test("every filter combination, two services, profile me", async (t) => {
  const services = [F.NETFLIX, F.DISNEY];
  const p = await openWith(F.PROFILES, services);
  const btn = [...p.$("profiles").querySelectorAll("button")].find((b) => b.textContent === F.PROFILES.me.name);
  await p.click(btn);
  await p.choose("ratingsWeight", 25);
  const n = await sweep(p, { ...F.PROFILES.me }, services);
  assert.ok(n > 100);
  t.diagnostic(n + " combinations checked");
});

for (const id of ["me", "home"])
  test(`every filter combination, profile ${id}`, async (t) => {
    const p = await openWith(F.PROFILES);
    const btn = [...p.$("profiles").querySelectorAll("button")].find((b) => b.textContent === F.PROFILES[id].name);
    await p.click(btn);
    const on = [...p.$("profiles").querySelectorAll("button")].find((b) => b.textContent === F.PROFILES[id].name);
    assert.equal(on.getAttribute("aria-pressed"), "true", "the chosen profile is marked as on");
    const prof = { ...F.PROFILES[id] };
    await p.choose("ratingsWeight", 25);
    const n = await sweep(p, prof);
    assert.ok(n > 100);
    t.diagnostic(n + " combinations checked");
  });

test("scores not loaded yet: every filter on a fresh page, no profile", async (t) => {
  const p = await openWith(null);
  const n = await sweep(p, null, null, true);
  assert.ok(n > 100);
  t.diagnostic(n + " combinations checked");
});

test("scores not loaded yet: every filter on a fresh page, profile me, two services", async (t) => {
  const services = [F.NETFLIX, F.DISNEY];
  const p = await openWith(F.PROFILES, services);
  const btn = [...p.$("profiles").querySelectorAll("button")].find((b) => b.textContent === F.PROFILES.me.name);
  await p.click(btn);
  await p.choose("ratingsWeight", 25);
  const n = await sweep(p, { ...F.PROFILES.me }, services, true);
  assert.ok(n > 100);
  t.diagnostic(n + " combinations checked");
});

test("the list keeps its order while scores arrive and filters go on and off", async () => {
  const p = await openWith(F.PROFILES);
  for (const sort of ["rating", "rt", "popular", "newest", "match"]) {
    await p.choose("sort", sort);
    await p.choose("hideWatched", false);
    const before = p.keys();
    await p.scrollAll(); // scores arrive for the cards on screen
    assert.deepEqual(p.keys(), before, sort + ": arriving scores do not move cards");
    await p.choose("hideWatched", true);
    await p.choose("hideWatched", false);
    const after = p.keys();
    // titles whose score turned out missing may leave the IMDb / RT sorts; the rest keep their order
    // and titles further down move up into their place; the titles on screen both times keep their order
    assert.deepEqual(after.filter((k) => before.includes(k)), before.filter((k) => after.includes(k)), sort + ": order unchanged after Hide watched on and off");
    assert.ok(after.filter((k) => before.includes(k)).length >= 40, sort + ": most titles stay");
    await p.choose("mood", "Emotional");
    await p.choose("mood", "");
    assert.deepEqual(p.keys(), after, sort + ": order unchanged after a filter on and off");
  }
});
