"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeStorage, fakeFetch, loadScripts } = require("./helpers.js");

const load = (opts) => loadScripts(["lib/core.js", "lib/api.js"], opts).RLApi;

test("settings have defaults and merge patches", async () => {
  const A = load();
  const s = await A.getSettings();
  assert.equal(s.omdbKey, "");
  const next = await A.saveSettings({ omdbKey: "k1" });
  assert.equal(next.omdbKey, "k1");
  assert.equal(next.omdbDailyLimit, 950);
  assert.equal((await A.getSettings()).omdbKey, "k1");
});

test("guessRegion reads the browser locale", () => {
  assert.equal(load({ language: "en-AE" }).guessRegion(), "AE");
  assert.equal(load({ language: "ja" }).guessRegion(), "JP");
  assert.equal(load({ language: "@@" }).guessRegion(), "US");
});

test("cache: hits, misses stored as null, expiry, prune, clear", async () => {
  const storage = fakeStorage({ settings: { omdbKey: "x" }, profiles: {} });
  const A = load({ storage });
  await A.cacheSet("a", { v: 1 }, 60000);
  await A.cacheSet("miss", null, 60000);
  assert.deepEqual(await A.cacheGet("a"), { v: 1 });
  assert.equal(await A.cacheGet("miss"), null);
  assert.equal(await A.cacheGet("nothing"), undefined);
  storage.data["c:old"] = { v: 1, exp: Date.now() - 1 };
  assert.equal(await A.cacheGet("old"), undefined);
  assert.equal(await A.pruneCache(), 1);
  assert.ok(!("c:old" in storage.data));
  storage.data.omdbBudget = { day: "x", used: 1 };
  assert.equal(await A.clearCache(), 3);
  assert.deepEqual(Object.keys(storage.data).sort(), ["profiles", "settings"]);
});

test("limiter never runs more than max at once", async () => {
  const A = load();
  const limit = A.createLimiter(2);
  let active = 0;
  let peak = 0;
  const job = () => limit(async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return 1;
  });
  const out = await Promise.all(Array.from({ length: 7 }, job));
  assert.equal(out.length, 7);
  assert.equal(peak, 2);
});

test("omdb: key, budget, not found, invalid key, limit", async () => {
  const storage = fakeStorage({ settings: { omdbKey: "abc", omdbDailyLimit: 3 } });
  const fetch = fakeFetch((u) => {
    if (u.searchParams.get("t") === "Found") return { Response: "True", Title: "Found" };
    // OMDb answers these with HTTP 401 and explains in the body
    if (u.searchParams.get("t") === "Bad key") return { status: 401, body: { Response: "False", Error: "Invalid API key!" } };
    if (u.searchParams.get("t") === "Limit") return { status: 401, body: { Response: "False", Error: "Request limit reached!" } };
    if (u.searchParams.get("t") === "No key") return { status: 401, body: { Response: "False", Error: "No API key provided." } };
    if (u.searchParams.get("t") === "Empty 401") return { status: 401, body: null };
    return { Response: "False", Error: "Movie not found!" };
  });
  const A = load({ storage, fetch });
  assert.equal((await A.omdb({ t: "Found", y: "" })).Title, "Found");
  assert.equal(fetch.calls[0].url.searchParams.get("apikey"), "abc");
  assert.ok(!fetch.calls[0].url.searchParams.has("y"), "empty params are left out");
  assert.equal(await A.omdb({ t: "Nope" }), null);
  await assert.rejects(A.omdb({ t: "Bad key" }), (e) => e.code === "auth" && /activate/.test(e.message));
  await assert.rejects(A.omdb({ t: "Found" }), (e) => e.code === "limit"); // budget of 3 used
  assert.equal(fetch.calls.length, 3);
  assert.equal(storage.data.omdbBudget.used, 3);

  const more = load({ storage: fakeStorage({ settings: { omdbKey: "abc" } }), fetch });
  await assert.rejects(more.omdb({ t: "No key" }), (e) => e.code === "auth" && /No API key/.test(e.message));
  await assert.rejects(more.omdb({ t: "Empty 401" }), (e) => e.code === "auth");

  const noKey = load({ storage: fakeStorage(), fetch });
  await assert.rejects(noKey.omdb({ t: "Found" }), (e) => e.code === "nokey");

  const limited = load({ storage: fakeStorage({ settings: { omdbKey: "abc" } }), fetch });
  await assert.rejects(limited.omdb({ t: "Limit" }), (e) => e.code === "limit");
});

test("omdb budget is exact under concurrent calls", async () => {
  const storage = fakeStorage({ settings: { omdbKey: "abc", omdbDailyLimit: 5 } });
  const fetch = fakeFetch(() => ({ Response: "True" }));
  const A = load({ storage, fetch });
  const results = await Promise.allSettled(Array.from({ length: 9 }, () => A.omdb({ t: "x" })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 5);
  assert.equal(fetch.calls.length, 5);
});

test("tmdb: v3 key in the query, v4 token as a header", async () => {
  const fetch = fakeFetch(() => ({ ok: 1 }));
  const v3 = load({ storage: fakeStorage({ settings: { tmdbKey: "a".repeat(32) } }), fetch });
  await v3.tmdb("/configuration", { page: 2, empty: "" });
  assert.equal(fetch.calls[0].url.pathname, "/3/configuration");
  assert.equal(fetch.calls[0].url.searchParams.get("api_key"), "a".repeat(32));
  assert.equal(fetch.calls[0].url.searchParams.get("page"), "2");
  assert.ok(!fetch.calls[0].url.searchParams.has("empty"));
  const token = "eyJ" + "b".repeat(200);
  const v4 = load({ storage: fakeStorage({ settings: { tmdbKey: token } }), fetch });
  await v4.tmdb("/configuration");
  assert.equal(fetch.calls[1].init.headers.Authorization, "Bearer " + token);
  assert.ok(!fetch.calls[1].url.searchParams.has("api_key"));
});

test("tmdb: retries busy answers, maps 401 and 404, gives up on network errors", async () => {
  let n = 0;
  const fetch = fakeFetch((u) => {
    if (u.pathname.endsWith("/busy")) return ++n < 3 ? { status: 429, body: {}, headers: { "Retry-After": "0" } } : { done: true };
    if (u.pathname.endsWith("/missing")) return { status: 404, body: {} };
    if (u.pathname.endsWith("/denied")) return { status: 401, body: {} };
    if (u.pathname.endsWith("/teapot")) return { status: 418, body: {} };
    return new TypeError("Failed to fetch");
  });
  const A = load({ storage: fakeStorage({ settings: { tmdbKey: "k" } }), fetch });
  assert.deepEqual(await A.tmdb("/busy"), { done: true });
  assert.equal(await A.tmdb("/missing"), null);
  await assert.rejects(A.tmdb("/denied"), (e) => e.code === "auth" && /TMDB/.test(e.message));
  await assert.rejects(A.tmdb("/teapot"), (e) => e.code === "http");
  await assert.rejects(A.tmdb("/offline"), (e) => e.code === "network");
  await assert.rejects(load({ storage: fakeStorage() }).tmdb("/x"), (e) => e.code === "nokey");
});
