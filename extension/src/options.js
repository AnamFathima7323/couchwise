/* Settings page: keys, region, streaming services, profiles (import from Netflix's viewing-history file, rebuild, delete) and data. */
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

  // ---------- streaming services ----------

  const SERVICES_SHOWN = 12; // the rest behind "Show all"
  let serviceToken = 0;

  const tickedServices = () => [...document.querySelectorAll("#services input:checked")].map((x) => Number(x.value));

  /**
   * Ticks for the services TMDB lists in the chosen country. chosen: ids to tick (the saved
   * ones, or what is ticked now when the country changes).
   */
  async function renderServices(settings, chosen) {
    const token = ++serviceToken;
    const box = $("services");
    const more = $("services-more");
    const region = $("region").value || settings.region || A.guessRegion();
    const want = new Set(chosen || B.servicesOf(settings));
    const { catalogue } = await chrome.storage.local.get("catalogue");
    const known = (catalogue && catalogue.names) || {};
    let list = null;
    let problem = "";
    if (settings.tmdbKey) {
      try {
        list = await B.serviceList(settings, region);
      } catch (e) {
        problem = "Could not load the services in your country (" + e.message + ").";
      }
    } else problem = "Save your TMDB key to see every service in your country.";
    if (token !== serviceToken) return;
    if (!list || !list.length) {
      // without TMDB's list, still show what is chosen, so saving keeps it
      list = [...want].map((id) => ({ id, name: known[id] || (id === B.NETFLIX ? "Netflix" : "Service " + id) }));
      if (!problem) problem = "TMDB lists no streaming services for this country.";
    }
    const ids = new Set(list.map((s) => s.id));
    // a service ticked for another country that this one does not have is left out
    let ticks = [...want].filter((id) => ids.has(id));
    if (!ticks.length) ticks = ids.has(B.NETFLIX) ? [B.NETFLIX] : [list[0].id];
    box.textContent = "";
    const why = { store: "rent or buy", free: "free channel", copy: "same titles as the main plan", small: "few titles here" };
    let shown = 0;
    list.forEach((s) => {
      const on = ticks.includes(s.id);
      // stores, free channels, plan copies and tiny services go under "Show all", unless ticked
      const tucked = !!s.hidden || shown >= SERVICES_SHOWN;
      if (!tucked) shown++;
      box.append(
        el("label", { class: "check", hidden: tucked && !on }, el("input", { type: "checkbox", value: s.id, checked: on }), s.name, s.hidden ? el("span", { class: "muted small", text: " (" + why[s.hidden] + ")" }) : null)
      );
    });
    const hiddenCount = box.querySelectorAll("label[hidden]").length;
    more.hidden = !hiddenCount;
    more.textContent = "Show all " + list.length + " services";
    $("services-hint").textContent = problem || "Tick the services you have. Couchwise downloads only what streams on those, and you can change them any time.";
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
    const services = tickedServices();
    if (!services.length) return setStatus(status, "Tick at least one streaming service.", "error");
    const patch = { omdbKey: $("omdb").value.trim(), tmdbKey: $("tmdb").value.trim(), region: $("region").value || A.guessRegion(), services };
    const before = await A.getSettings();
    let settings = await A.saveSettings(patch);
    setStatus(status, "Testing...", "");
    const { problems, tmdbOk } = await testKeys(settings);
    setStatus(status, problems.length ? problems.join(". ") + "." : "Both keys work.", problems.length ? "error" : "ok");
    // Building the catalogue and profiles needs only TMDB, so an OMDb problem does not stop it.
    if (!tmdbOk) return;
    // the list of services needs the TMDB key, so a first save fills it in
    if (!before.tmdbKey || before.region !== settings.region) await renderServices(settings);
    // keep only services the country has (the list may have just loaded)
    const shown = tickedServices();
    if (shown.length && B.servicesOf({ services: shown }).join() !== B.servicesOf(settings).join()) settings = await A.saveSettings({ services: shown });
    const catalogue = B.upgradeCatalogue((await chrome.storage.local.get("catalogue")).catalogue);
    // compared with the settings saved before, too: an open Couchwise page may already have
    // updated the catalogue for the new services, and the profiles still need rebuilding
    const servicesChanged = B.servicesOf(before).join() !== B.servicesOf(settings).join();
    const changed = servicesChanged || before.region !== settings.region || !catalogue || catalogue.region !== settings.region || !B.isFresh(catalogue, catalogue.region, B.servicesOf(settings));
    if (changed) {
      await runTask("Loading what streams on your services in " + $("region").selectedOptions[0].textContent, async (say) => {
        // only newly ticked services download; the rest is kept
        await B.getCatalogue(settings, say);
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
    const names = catalogue && catalogue.names ? Object.values(catalogue.names).join(", ") : "Netflix";
    const cat = catalogue ? `Catalogue: ${catalogue.items.length.toLocaleString()} titles on ${names} in ${catalogue.region}, loaded ${new Date(catalogue.at).toLocaleDateString()}.` : "Catalogue: not loaded yet.";
    $("usage").textContent = `OMDb lookups today: ${used} of ${settings.omdbDailyLimit}. ${cat}`;
  }

  async function init() {
    await B.expireProfiles();
    const settings = await A.getSettings();
    $("omdb").value = settings.omdbKey;
    $("tmdb").value = settings.tmdbKey;
    fillRegions(settings);
    renderServices(settings);
    $("region").addEventListener("change", async () => renderServices(await A.getSettings(), tickedServices()));
    $("services-more").addEventListener("click", () => {
      for (const l of $("services").querySelectorAll("label[hidden]")) l.hidden = false;
      $("services-more").hidden = true;
    });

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
      await runTask("Refreshing the catalogue", async (say) => {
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
