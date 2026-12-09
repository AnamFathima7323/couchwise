// Loads the extension's browser scripts into a Node vm with a fake chrome.storage and fetch.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = path.join(__dirname, "..", "extension", "src");

function fakeStorage(initial) {
  const data = { ...(initial || {}) };
  // Chrome's storage gives objects back with their keys in A-Z order; doing the same here
  // catches code that relies on the order it saved them in.
  const sortKeys = (v) =>
    Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
  const clone = (v) => (v === undefined ? undefined : sortKeys(JSON.parse(JSON.stringify(v))));
  return {
    data,
    async get(keys) {
      if (keys == null) return clone(data);
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in data) out[k] = clone(data[k]);
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) data[k] = clone(v);
    },
    async remove(keys) {
      for (const k of [].concat(keys)) delete data[k];
    },
    async clear() {
      for (const k of Object.keys(data)) delete data[k];
    }
  };
}

/** routes: (url: URL, init) => {status, body, headers} or a body object (status 200). */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    const u = new URL(url);
    calls.push({ url: u, init });
    let res = await routes(u, init);
    if (res instanceof Error) throw res;
    if (!res || typeof res.status !== "number") res = { status: 200, body: res };
    const headers = new Map(Object.entries(res.headers || {}));
    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 300,
      headers: { get: (k) => headers.get(k) ?? null },
      json: async () => JSON.parse(JSON.stringify(res.body))
    };
  };
  fn.calls = calls;
  return fn;
}

/** navigator.locks stand-in: calls with the same name run one after another. */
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

function loadScripts(files, { storage, fetch, language, chrome: chromeExtra } = {}) {
  const chrome = { storage: { local: storage || fakeStorage() }, ...(chromeExtra || {}) };
  const ctx = {
    chrome,
    fetch: fetch || (async () => { throw new Error("no network in tests"); }),
    navigator: { language: language || "en-US", locks: fakeLocks() },
    URL,
    Intl,
    console,
    setTimeout: (fn) => setTimeout(fn, 0), // retries wait no real time
    clearTimeout
  };
  ctx.self = ctx;
  ctx.globalThis = ctx;
  ctx.importScripts = (...names) => {
    for (const n of names) vm.runInContext(fs.readFileSync(path.join(SRC, n), "utf8"), ctx, { filename: n });
  };
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(SRC, f), "utf8"), ctx, { filename: f });
  return ctx;
}

module.exports = { fakeStorage, fakeFetch, loadScripts, SRC };
