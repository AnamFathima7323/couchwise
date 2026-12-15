/*
 * Background worker: opens Couchwise from the toolbar button and keeps stored data within
 * the limits of the services it comes from. Nothing here runs on any website.
 */
importScripts("lib/core.js", "lib/api.js", "lib/builder.js");

const APP = "src/app.html";

/** Focuses an open Couchwise tab, or opens one. */
async function openApp(hash) {
  const url = chrome.runtime.getURL(APP);
  // getContexts lists this extension's own pages without needing the "tabs" permission
  const open = (await chrome.runtime.getContexts({ contextTypes: ["TAB"] })).find((c) => c.documentUrl && c.documentUrl.startsWith(url) && c.tabId >= 0);
  if (open) {
    await chrome.tabs.update(open.tabId, { active: true });
    if (open.windowId >= 0) await chrome.windows.update(open.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url: url + (hash || "") });
}

async function tidy() {
  await self.RLApi.pruneCache();
  await self.RLBuilder.expireProfiles();
  await self.RLBuilder.expireWatchlist();
  const { catalogue } = await chrome.storage.local.get("catalogue");
  if (catalogue && Date.now() - catalogue.at > self.RLBuilder.PROFILE_MAX_AGE) await chrome.storage.local.remove("catalogue");
}

chrome.action.onClicked.addListener(() => {
  openApp().catch(() => {});
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") chrome.runtime.openOptionsPage();
  tidy().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  tidy().catch(() => {});
});
