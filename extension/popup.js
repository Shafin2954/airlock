"use strict";
const $ = (id) => document.getElementById(id);
const defaults = { pasteGuard: true, sendGuard: true };

chrome.storage.sync.get(defaults).then((v) => {
  for (const k of Object.keys(defaults)) {
    $(k).checked = v[k];
    $(k).addEventListener("change", () => chrome.storage.sync.set({ [k]: $(k).checked }));
  }
});

let tabId = null;
chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
  tabId = tab && tab.id;
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: "airlock:ping" });
    if (r && r.site) {
      $("status").textContent = r.scanning
        ? `A scan is running in this ${r.site} tab.`
        : `Reads your ${r.site} conversations from ${r.site === "Claude" ? "claude.ai" : "chatgpt.com"} with your current sign-in, then audits them here. Nothing is sent anywhere else.`;
      $("scan").textContent = `Scan my ${r.site} history`;
      $("scan").disabled = !!r.scanning;
      return;
    }
  } catch {}
  $("status").textContent = "Open claude.ai or chatgpt.com (and reload it if it was already open) to scan your history.";
});

$("scan").addEventListener("click", async () => {
  $("scan").disabled = true;
  await chrome.tabs.sendMessage(tabId, { type: "airlock:scan" });
  window.close();
});

$("last").addEventListener("click", async () => {
  const { report } = await chrome.storage.local.get("report");
  if (!report) {
    $("status").textContent = "No report yet. Run a scan first.";
    return;
  }
  chrome.tabs.create({ url: chrome.runtime.getURL("report.html") });
});
