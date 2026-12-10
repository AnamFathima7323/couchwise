// Opens a real extension page (app.html or options.html) in jsdom with its own scripts, a
// fake chrome.storage, a fake network and a controllable IntersectionObserver, and gives
// the tests ways to click, choose, type and read the page like a person would.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");
const { fakeStorage, fakeFetch } = require("../helpers.js");

const SRC = path.join(__dirname, "..", "..", "extension", "src");

function fakeLocks() {
  const chains = new Map();
  return {
    request(name, fn) {
      const prev = chains.get(name) || Promise.resolve();
      const step = prev.then(() => fn());
      chains.set(name, step.catch(() => {}));
      return step;
    }
  };
}

/** Lets every pending promise, fake fetch and zero-delay timer run. */
async function settle(rounds) {
  for (let i = 0; i < (rounds || 40); i++) await new Promise((r) => (i % 4 === 3 ? setTimeout(r, 0) : setImmediate(r)));
}

/**
 * page: "app.html" | "options.html". storage: initial chrome.storage.local contents.
 * routes: fake network (see fixture.routes). confirm/alert answers can be set on the result.
 */
async function open(page, { storage, routes, language } = {}) {
  const html = fs.readFileSync(path.join(SRC, page), "utf8");
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => errors.push(e));
  virtualConsole.on("error", (...a) => errors.push(new Error(a.join(" "))));
  const dom = new JSDOM(html, { runScripts: "outside-only", url: "chrome-extension://couchwise/src/" + page, pretendToBeVisual: true, virtualConsole });
  const w = dom.window;
  const store = fakeStorage(storage);
  const changeListeners = [];
  w.chrome = { storage: { local: store, onChanged: { addListener: (f) => changeListeners.push(f) } } };
  const fetch = fakeFetch(routes || (() => ({ status: 404, body: {} })));
  w.fetch = fetch;
  Object.defineProperty(w.navigator, "locks", { value: fakeLocks(), configurable: true });
  Object.defineProperty(w.navigator, "language", { value: language || "en-GB", configurable: true });
  w.CSS = { escape: (s) => String(s).replace(/["\\\]]/g, "\\$&") };
  const io = { current: null };
  w.IntersectionObserver = class {
    constructor(cb) {
      this.cb = cb;
      this.els = new Set();
      io.current = this;
    }
    observe(e) {
      this.els.add(e);
    }
    unobserve(e) {
      this.els.delete(e);
    }
    disconnect() {
      this.els.clear();
    }
  };
  // retries and debounces wait no real time
  const realSetTimeout = w.setTimeout.bind(w);
  w.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, 0, ...args);
  const dialogs = { confirm: true, alerts: [], confirms: [] };
  w.confirm = (m) => (dialogs.confirms.push(m), dialogs.confirm);
  w.alert = (m) => dialogs.alerts.push(m);
  w.addEventListener("error", (e) => errors.push(e.error || new Error(e.message)));
  w.addEventListener("unhandledrejection", (e) => errors.push(e.reason));

  // the page's own scripts, in the order the page lists them
  for (const [, src] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    try {
      w.eval(fs.readFileSync(path.join(SRC, src), "utf8") + "\n//# sourceURL=" + src);
    } catch (e) {
      errors.push(e);
    }
  }
  await settle();

  const $ = (id) => w.document.getElementById(id);
  const api = {
    window: w,
    document: w.document,
    storage: store,
    fetch,
    errors,
    dialogs,
    $,
    settle,
    /** Fires a chrome.storage change, as Chrome does when another page saves. */
    async storageChanged(changes) {
      for (const f of changeListeners) await f(changes, "local");
      await settle();
    },
    /** Picks an option in a select (or sets a checkbox) and fires "change", as a click would. */
    async choose(id, value) {
      const e = $(id);
      if (e.type === "checkbox") e.checked = !!value;
      else {
        if (e.tagName === "SELECT" && ![...e.options].some((o) => o.value === String(value))) throw new Error(`#${id} has no option ${value}`);
        e.value = String(value);
      }
      e.dispatchEvent(new w.Event("change", { bubbles: true }));
      await settle(4);
    },
    async click(node) {
      node.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
      await settle();
    },
    async key(k, opts) {
      w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true, ...(opts || {}) }));
      await settle();
    },
    async submit(formId) {
      $(formId).dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
      await settle(80);
    },
    options: (id) => [...$(id).options].map((o) => o.value),
    optionLabels: (id) => [...$(id).options].map((o) => o.textContent),
    cards: () => [...$("list").querySelectorAll(".card")],
    keys: () => [...$("list").querySelectorAll(".card")].map((c) => c.dataset.key),
    card: (key) => $("list").querySelector('.card[data-key="' + key + '"]'),
    pills: (key) => [...$("list").querySelector('.card[data-key="' + key + '"] .pills').children].map((p) => p.textContent),
    text: (id) => $(id).textContent,
    /** Scrolls every card on the page into view, which makes the page fetch their scores. */
    async scrollAll() {
      const o = io.current;
      if (!o) return;
      o.cb([...o.els].map((target) => ({ isIntersecting: true, target })));
      await settle(80);
    },
    observedCount: () => (io.current ? io.current.els.size : 0),
    close: () => w.close()
  };
  return api;
}

module.exports = { open, settle, SRC };
