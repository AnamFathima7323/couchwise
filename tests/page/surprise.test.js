// "Surprise me": a well-rated, unwatched title from the list as filtered, best for the
// profile's taste, with a short note on why to watch it, and "Another one".
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("./harness.js");
const F = require("./fixture.js");
const C = require("../../extension/src/lib/core.js");

const SETTINGS = { tmdbKey: "k".repeat(32), omdbKey: "abcd1234", region: F.REGION };
const tmdbRating = (t) => (t.votes >= 20 ? t.vote : null);

async function open(extra, services) {
  const p = await H.open("app.html", {
    storage: { settings: services ? { ...SETTINGS, services } : SETTINGS, catalogue: F.storedCatalogue(0, services), ...(extra || {}) },
    routes: F.routes()
  });
  p.window.Math.random = () => 0; // always the first of the candidates, so the pick is known
  return p;
}

async function surprise(p, button) {
  await p.click(button || p.$("surprise"));
  await p.settle(60);
  const d = p.$("detail");
  return { hidden: d.hidden, title: d.querySelector("h2") && d.querySelector("h2").textContent, note: (d.querySelector(".why-watch") || {}).textContent || "" };
}

/** Best TMDB-rated titles first (no scores looked up yet), as the pick ranks them with no profile. */
const byRating = (titles) =>
  titles
    .filter((t) => tmdbRating(t) != null && tmdbRating(t) >= 7)
    .sort((a, b) => tmdbRating(b) - tmdbRating(a) || b.popularity - a.popularity);

test("no profile: the best-rated title, a note from real data, and Another one", async () => {
  const p = await open();
  const want = byRating(F.TITLES);
  const first = await surprise(p);
  assert.equal(first.hidden, false);
  assert.equal(first.title, want[0].name);
  assert.match(first.note, /^Why watch it: /);
  assert.ok(first.note.includes("Viewers rate it " + tmdbRating(want[0]).toFixed(1) + " on TMDB."), first.note);
  assert.ok(!/match/.test(first.note), "no match line without a profile");
  assert.ok(!/undefined|null|NaN/.test(first.note));

  const again = await surprise(p, p.$("surprise-again"));
  assert.equal(again.title, want[1].name, "Another one does not repeat the last pick");
  assert.deepEqual(p.errors, []);
});

test("the pick follows the filters, and says so when nothing fits", async () => {
  const p = await open();
  await p.choose("kind", "series");
  const show = await surprise(p);
  assert.equal(show.title, byRating(F.TITLES.filter((t) => t.type === "tv"))[0].name);
  assert.match(show.note, / show[ .]/);
  p.$("detail").querySelector(".x").click();

  await p.choose("kind", "");
  await p.choose("lang", "Hindi");
  const hindi = await surprise(p);
  const t = F.TITLES.find((x) => x.name === hindi.title);
  assert.equal(t.lang, "hi");
  assert.match(hindi.note, /Hindi/);
  p.$("detail").querySelector(".x").click();

  await p.choose("minRating", "8");
  await p.choose("lang", "Korean");
  await p.choose("kind", "movie");
  await p.choose("mood", "Mind-bending");
  if (p.keys().length === 0) {
    const none = await surprise(p);
    assert.equal(none.hidden, true);
    assert.match(p.text("notice"), /Nothing to suggest with these filters/);
  }
  assert.deepEqual(p.errors, []);
});

test("with a profile: never a watched title, and the match and why lead the note", async () => {
  const me = F.PROFILES.me;
  const p = await open({ profiles: F.PROFILES });
  const seen = new Set([...Object.keys(me.watched), ...F.TITLES.filter((t) => me.watchedTitles[C.norm(t.name)]).map((t) => t.key)]);
  await p.click([...p.$("profiles").querySelectorAll("button")].find((b) => b.textContent === me.name));
  await p.choose("hideWatched", false); // even when watched titles are on the list
  const picks = [];
  for (let k = 0; k < 8; k++) {
    const s = await surprise(p, k ? p.$("surprise-again") : undefined);
    const t = F.TITLES.find((x) => x.name === s.title);
    assert.ok(t && !seen.has(t.key), s.title + " was watched");
    const pct = s.note.match(/A (\d+)% match for /);
    if (pct) assert.ok(Number(pct[1]) >= 60, "only a good match is given as a reason");
    picks.push(s);
  }
  assert.ok(picks.some((s) => new RegExp("^Why watch it: A \\d+% match for " + me.name + ", because you watched ").test(s.note)), "a recommended pick says why");
  assert.equal(new Set(picks.map((s) => s.title)).size, picks.length, "eight different picks in a row");
  assert.deepEqual(p.errors, []);
});

test("with scores loaded the note gives IMDb and Rotten Tomatoes; with two services it says where", async () => {
  const both = [F.NETFLIX, F.DISNEY];
  const p = await open({}, both);
  await p.choose("sort", "rating");
  await p.scrollAll();
  while (!p.$("more").hidden) {
    await p.click(p.$("more"));
    await p.scrollAll();
  }
  const s = await surprise(p);
  const t = F.ALL.find((x) => x.name === s.title);
  assert.ok(t.imdb != null, "the best-rated pick has an IMDb score");
  assert.ok(s.note.includes("Rated " + t.imdb.toFixed(1) + " on IMDb"), s.note);
  if (t.rt != null && t.rt >= 75) assert.ok(s.note.includes(t.rt + "% on Rotten Tomatoes"));
  assert.ok(s.note.includes("On " + t.services.map((id) => F.NAMES[id]).join(" and ") + "."), s.note);
  assert.deepEqual(p.errors, []);
});

test("during a search the pick still comes from your services, and the search stays", async () => {
  const p = await open();
  p.$("search").value = "outside";
  await p.submit("search-form");
  const s = await surprise(p);
  assert.notEqual(s.title, "Outside Film");
  assert.ok(F.TITLES.some((t) => t.name === s.title));
  assert.deepEqual(p.keys(), ["movie:9001"], "search results unchanged");
  assert.deepEqual(p.errors, []);
});

// ---------- review, 10 Dec ----------

/** The page with a catalogue of only these fixture titles, each changed by edit. */
async function openWith(keys, edit) {
  const cat = F.storedCatalogue();
  cat.items = cat.items.filter((i) => keys.includes(i.k)).map((i) => ({ ...i, ...(edit || {}) }));
  const p = await H.open("app.html", { storage: { settings: SETTINGS, catalogue: cat }, routes: F.routes() });
  p.window.Math.random = () => 0;
  return p;
}

test("Another one never shows the same title twice in a row, even when every candidate was shown lately", async () => {
  // three titles whose IMDb scores (found when their details open) keep them well rated
  const keys = [3, 6, 7].map((k) => F.TITLES[k].key);
  const p = await openWith(keys, { v: 8, c: 100 });
  const seen = [];
  for (let k = 0; k < 12; k++) seen.push((await surprise(p, k ? p.$("surprise-again") : undefined)).title);
  for (let k = 1; k < seen.length; k++) assert.notEqual(seen[k], seen[k - 1], "pick " + (k + 1) + " repeats the one before: " + seen.join(", "));
  assert.equal(new Set(seen).size, 3);
  assert.deepEqual(p.errors, []);
});

test("one title only: Another one shows it again rather than nothing", async () => {
  const p = await openWith([F.TITLES[0].key]);
  const a = await surprise(p);
  const b = await surprise(p, p.$("surprise-again"));
  assert.equal(a.title, F.TITLES[0].name);
  assert.equal(b.title, F.TITLES[0].name);
  assert.deepEqual(p.errors, []);
});

test("closing the details after Another one puts focus back on Surprise me", async () => {
  const p = await open();
  p.$("surprise").focus();
  await surprise(p);
  const again = p.$("surprise-again");
  again.focus();
  await surprise(p, again);
  await p.key("Escape");
  assert.equal(p.$("detail").hidden, true);
  assert.equal(p.document.activeElement, p.$("surprise"));
});

test("the note says A or An as the words are spoken", async () => {
  const key = F.TITLES.find((t) => t.type === "movie").key;
  const cases = [
    [{ y: "2019", l: "en", g: [] }, "A 2019 English film."],
    [{ y: "1899", l: "en", g: [] }, "An 1899 English film."],
    [{ y: "1188", l: "", g: [] }, "An 1188 film."],
    [{ y: "", l: "en", g: [] }, "An English film."],
    [{ y: "", l: "uk", g: [] }, "A Ukrainian film."],
    [{ y: "", l: "ur", g: [] }, "An Urdu film."],
    [{ y: "", l: "xx", g: ["Action"] }, "An action film."],
    [{ y: "", l: "", g: [] }, "A film."]
  ];
  for (const [edit, want] of cases) {
    const p = await openWith([key], edit);
    const s = await surprise(p);
    assert.ok(s.note.includes(want), JSON.stringify(edit) + ": " + s.note);
    assert.deepEqual(p.errors, []);
  }
});
