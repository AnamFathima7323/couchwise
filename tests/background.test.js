"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { fakeStorage, loadScripts } = require("./helpers.js");

/** Loads the worker with fake chrome APIs and records what it opens. */
function worker({ contexts = [], initial } = {}) {
  const storage = fakeStorage(initial);
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => (listeners[name] = fn) });
  const log = [];
  const chrome = {
    runtime: {
      id: "ext-id",
      onInstalled: on("installed"),
      onStartup: on("startup"),
      getURL: (p) => "chrome-extension://ext-id/" + p,
      getContexts: async () => contexts,
      openOptionsPage: async () => log.push("options")
    },
    action: { onClicked: on("action") },
    tabs: { create: async ({ url }) => log.push("create " + url), update: async (id) => log.push("focus tab " + id) },
    windows: { update: async (id) => log.push("focus window " + id) }
  };
  loadScripts(["background.js"], { storage, chrome });
  const settle = () => new Promise((r) => setTimeout(r, 20));
  return { listeners, log, storage, settle };
}

test("the worker listens for no messages and runs on no website", () => {
  const w = worker();
  assert.deepEqual(Object.keys(w.listeners).sort(), ["action", "installed", "startup"]);
});

test("the toolbar button opens Couchwise, or focuses the open tab", async () => {
  const w = worker();
  w.listeners.action();
  await w.settle();
  assert.deepEqual(w.log, ["create chrome-extension://ext-id/src/app.html"]);
  const w2 = worker({ contexts: [{ documentUrl: "chrome-extension://ext-id/src/options.html", tabId: 3, windowId: 1 }, { documentUrl: "chrome-extension://ext-id/src/app.html", tabId: 7, windowId: 2 }] });
  w2.listeners.action();
  await w2.settle();
  assert.deepEqual(w2.log, ["focus tab 7", "focus window 2"]);
});

test("first install opens the settings; tidy-up expires old data", async () => {
  const now = Date.now();
  const w = worker({
    initial: {
      profiles: { a: { id: "a", name: "A", builtAt: now - 200 * 86400000 }, b: { id: "b", name: "B", builtAt: now } },
      catalogue: { region: "US", at: now - 200 * 86400000, items: [] },
      "c:old": { v: 1, exp: now - 1 },
      watchlist: { "movie:1": { t: "Old", y: "2001", i: "/a.jpg", at: 5, u: now - 170 * 86400000 }, "movie:2": { t: "New", at: 6, u: now - 10 * 86400000 }, "movie:3": { at: 7, u: 0 } }
    }
  });
  w.listeners.installed({ reason: "install" });
  await w.settle();
  assert.deepEqual(w.log, ["options"]);
  assert.deepEqual(Object.keys(w.storage.data.profiles), ["b"]);
  assert.ok(!("catalogue" in w.storage.data));
  // My list keeps its TMDB details under six months even when Couchwise is not opened
  assert.deepEqual(JSON.parse(JSON.stringify(w.storage.data.watchlist)), { "movie:1": { at: 5, u: 0 }, "movie:2": { t: "New", at: 6, u: now - 10 * 86400000 }, "movie:3": { at: 7, u: 0 } });
  w.listeners.installed({ reason: "update" });
  await w.settle();
  assert.deepEqual(w.log, ["options"], "an update does not open anything");
});
