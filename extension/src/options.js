/* Settings page: keys, region, profiles (import from Netflix's viewing-history file, rebuild, delete) and data. */
(() => {
  "use strict";
  const C = self.RLCore;
  const A = self.RLApi;
  const B = self.RLBuilder;
  const $ = (id) => document.getElementById(id);

  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  };

  let busy = false;

  function setStatus(node, text, kind) {
    node.textContent = text;
    node.className = kind ? "status-" + kind : "";
  }

  // ---------- keys and region ----------

  // Codes Intl knows that are not countries.
  const NOT_COUNTRIES = new Set(["EU", "EZ", "QO", "UN", "XA", "XB", "ZZ", "AC", "CP", "DG", "EA", "IC", "TA", "AQ", "BV", "HM", "CQ"]);

  /** Every country, named by the browser itself, so the list works before any key is saved. */
  function fillRegions(settings) {
    const sel = $("region");
    const current = settings.region || A.guessRegion();
    const regions = [];
    try {
      const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
      const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      for (const a of L)
        for (const b of L) {
          const code = a + b;
          let name;
          try {
            name = names.of(code);
          } catch (_) {
            name = undefined;
          }
          if (name && name !== code && !NOT_COUNTRIES.has(code)) regions.push([code, name]);
        }
    } catch (_) {
      // very old browser: the current code alone
    }
    if (!regions.some(([c]) => c === current)) regions.push([current, current]);
    regions.sort((a, b) => a[1].localeCompare(b[1]));
    sel.textContent = "";
    for (const [code, name] of regions) sel.append(el("option", { value: code, selected: code === current }, name));
  }

  /** Tests both keys; returns {problems: [text], tmdbOk}. */
  async function testKeys(settings) {
    const problems = [];
    let tmdbOk = false;
    if (!settings.omdbKey) problems.push("OMDb key missing");
    else {
      try {
        const j = await A.omdb({ i: "tt0111161" }, settings);
        if (!j) problems.push("OMDb did not answer as expected");
      } catch (e) {
        problems.push("OMDb: " + e.message);
      }
    }
    if (!settings.tmdbKey) problems.push("TMDB key missing");
    else {
      try {
        await A.tmdb("/configuration", {}, settings);
        tmdbOk = true;
      } catch (e) {
        problems.push("TMDB: " + e.message);
      }
    }
    return { problems, tmdbOk };
  }

  async function onSaveKeys(e) {
    e.preventDefault();
    if (busy) return;
    const status = $("keys-status");
    const patch = { omdbKey: $("omdb").value.trim(), tmdbKey: $("tmdb").value.trim(), region: $("region").value || A.guessRegion() };
    const before = await A.getSettings();
    const settings = await A.saveSettings(patch);
    setStatus(status, "Testing...", "");
    const { problems, tmdbOk } = await testKeys(settings);
    setStatus(status, problems.length ? problems.join(". ") + "." : "Both keys work.", problems.length ? "error" : "ok");
    // Building the catalogue and profiles needs only TMDB, so an OMDb problem does not stop it.
    if (!tmdbOk) return;
    const { catalogue } = await chrome.storage.local.get("catalogue");
    const regionChanged = !catalogue || catalogue.region !== settings.region;
    if (regionChanged) {
      await runTask("Loading the Netflix catalogue for " + $("region").selectedOptions[0].textContent, async (say) => {
        await B.refreshCatalogue(settings, say);
        await rebuildAll(settings, say);
      });
    }
    await refreshStale();
  }

  // ---------- profiles ----------

  async function renderProfiles() {
    const box = $("profiles");
    const { profiles = {} } = await chrome.storage.local.get("profiles");
    box.textContent = "";
    const list = Object.values(profiles).sort((a, b) => a.name.localeCompare(b.name));
    const expired = await B.orphanHistories();
    if (!list.length && !expired.length) {
      box.append(el("p", { class: "muted", text: "No profiles imported yet." }));
      return;
    }
    for (const h of expired)
      box.append(
        el(
          "div",
          { class: "profile" },
          el("div", {}, el("b", { text: h.name }), el("div", { class: "muted", text: "Picks expired (data from TMDB is kept for six months at most). Your imported history is still here." })),
          el(
            "div",
            { class: "row" },
            el("button", { type: "button", onclick: () => rebuild(h.id) }, "Rebuild"),
            el(
              "button",
              {
                type: "button",
                class: "danger",
                onclick: async () => {
                  if (!confirm(`Delete the imported history for "${h.name}" from this browser?`)) return;
                  await B.deleteProfile(h.id);
                  renderProfiles();
                }
              },
              "Delete"
            )
          )
        )
      );
    for (const p of list) {
      const rated = p.stats.rated ? `, ${p.stats.rated} thumbs ratings` : "";
      const stats = `${p.stats.matched} of ${p.stats.titles} titles matched${rated}, ${p.recs.length} picks. Built ${new Date(p.builtAt).toLocaleDateString()} for ${p.region}.`;
      // Chrome's storage returns object keys in A-Z order, so sort by weight here
      const top = (m, n) => Object.entries(m || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k).join(", ");
      const topGenres = top(p.taste.genres, 5);
      const topLangs = top(p.taste.languages, 3);
      box.append(
        el(
          "div",
          { class: "profile" },
          el("div", {}, el("b", { text: p.name }), el("div", { class: "muted", text: stats }), topGenres ? el("div", { class: "muted", text: "Leans towards " + topGenres + (topLangs ? "; mostly " + topLangs : "") }) : null),
          el(
            "div",
            { class: "row" },
            el("button", { type: "button", class: "quiet", onclick: () => rebuild(p.id) }, "Rebuild"),
            el(
              "button",
              {
                type: "button",
                class: "danger",
                onclick: async () => {
                  if (!confirm(`Delete the profile "${p.name}" and its imported history from this browser?`)) return;
                  await B.deleteProfile(p.id);
                  renderProfiles();
                }
              },
              "Delete"
            )
          )
        )
      );
    }
  }

  async function rebuild(id) {
    const got = await chrome.storage.local.get("history:" + id);
    const raw = got["history:" + id];
    if (!raw) return alert("The imported history for this profile is missing. Import the viewing-history file again.");
    const settings = await A.getSettings();
    await runTask("Rebuilding " + raw.name, (say) => B.buildProfile({ ...raw, profileId: id }, settings, say));
  }

  /** Rebuilds every profile, including ones whose picks expired, from the stored histories. */
  async function rebuildAll(settings, say) {
    const all = await chrome.storage.local.get(null);
    for (const k of Object.keys(all)) if (k.startsWith("history:")) await B.buildProfile({ ...all[k], profileId: k.slice(8) }, settings, say);
  }

  async function runTask(title, fn) {
    if (busy) {
      alert("Another task is still running on this page.");
      return false;
    }
    busy = true;
    let ok = false;
    const panel = $("build");
    const status = $("build-status");
    panel.hidden = false;
    panel.querySelector("h2").textContent = title;
    setStatus(status, "Starting...", "");
    const buttons = [...document.querySelectorAll("button")];
    buttons.forEach((b) => (b.disabled = true));
    try {
      await fn((t) => setStatus(status, t, ""));
      setStatus(status, status.textContent || "Done.", "ok");
      ok = true;
    } catch (e) {
      const msg = (e && e.message) || String(e);
      setStatus(status, msg + (e && (e.code === "auth" || e.code === "nokey") ? " Check your keys above." : ""), "error");
    } finally {
      buttons.forEach((b) => (b.disabled = false));
      busy = false;
      renderProfiles();
      renderUsage();
    }
    return ok;
  }

  /** Rebuilds profiles that are due a refresh or expired, so picks stay current and within TMDB's six-month limit. */
  async function refreshStale() {
    const settings = await A.getSettings();
    if (!settings.tmdbKey || busy) return;
    const stale = await B.staleProfiles();
    const expired = await B.orphanHistories();
    if (!stale.length && !expired.length) return;
    await runTask("Refreshing picks", async (say) => {
      for (const p of stale) {
        const got = await chrome.storage.local.get("history:" + p.id);
        if (got["history:" + p.id]) await B.buildProfile({ ...got["history:" + p.id], profileId: p.id }, settings, (t) => say(p.name + ": " + t));
      }
      for (const h of expired) await B.buildProfile({ ...h, profileId: h.id }, settings, (t) => say(h.name + ": " + t));
    });
  }

  async function onCsv(e) {
    e.preventDefault();
    const file = $("csv-file").files[0];
    const name = $("csv-name").value.trim();
    if (!file || !name) return;
    if (file.size > 20 * 1024 * 1024) return alert("That file is too large to be a Netflix viewing history.");
    let rows;
    try {
      rows = C.historyFromCsv(await file.text(), C.localeDateOrder(navigator.language));
    } catch (err) {
      return alert(err.message);
    }
    if (!rows.length) return alert("No rows found in that file.");
    const settings = await A.getSettings();
    if (!settings.tmdbKey) return alert("Add your TMDB key first.");
    // keep the form filled in if building failed, so the user can fix the key and press Import again
    if (!(await runTask("Building " + name, (say) => B.buildProfile({ name, rows, ratings: [] }, settings, say)))) return;
    $("csv-form").reset();
    $("csv-name-hint").textContent = "";
  }

  // ---------- display and data ----------

  async function renderUsage() {
    const settings = await A.getSettings();
    const { omdbBudget, catalogue } = await chrome.storage.local.get(["omdbBudget", "catalogue"]);
    const today = new Date().toISOString().slice(0, 10);
    const used = omdbBudget && omdbBudget.day === today ? omdbBudget.used : 0;
    const cat = catalogue ? `Netflix catalogue: ${catalogue.items.length.toLocaleString()} titles for ${catalogue.region}, loaded ${new Date(catalogue.at).toLocaleDateString()}.` : "Netflix catalogue: not loaded yet.";
    $("usage").textContent = `OMDb lookups today: ${used} of ${settings.omdbDailyLimit}. ${cat}`;
  }

  async function init() {
    await B.expireProfiles();
    const settings = await A.getSettings();
    $("omdb").value = settings.omdbKey;
    $("tmdb").value = settings.tmdbKey;
    fillRegions(settings);

    document.querySelectorAll("[data-reveal]").forEach((b) =>
      b.addEventListener("click", () => {
        const input = $(b.dataset.reveal);
        input.type = input.type === "password" ? "text" : "password";
        b.textContent = input.type === "password" ? "Show" : "Hide";
      })
    );
    $("keys-form").addEventListener("submit", onSaveKeys);
    $("csv-form").addEventListener("submit", onCsv);
    $("csv-file").addEventListener("change", () => {
      // Netflix names the file after nothing useful, so the name field stays the user's choice.
      $("csv-name-hint").textContent = $("csv-file").files[0] ? "Selected: " + $("csv-file").files[0].name : "";
    });

    $("refresh-catalogue").addEventListener("click", async () => {
      const s = await A.getSettings();
      if (!s.tmdbKey) return setStatus($("data-status"), "Add your TMDB key first.", "error");
      await runTask("Refreshing the Netflix catalogue", async (say) => {
        await B.refreshCatalogue(s, say);
        await rebuildAll(s, say);
      });
    });
    $("clear-cache").addEventListener("click", async () => {
      const n = await A.clearCache();
      setStatus($("data-status"), `Cleared ${n} cached entries.`, "ok");
      renderUsage();
    });
    $("wipe").addEventListener("click", async () => {
      if (!confirm("Delete your keys, imported profiles and every cached rating from this browser? This cannot be undone.")) return;
      await chrome.storage.local.clear();
      location.reload();
    });

    renderProfiles();
    renderUsage();
    refreshStale();
  }

  window.addEventListener("beforeunload", (e) => {
    if (busy) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  init();
})();
