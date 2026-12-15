// Airlock background: receives a finished scan report from a content script, keeps it in local
// extension storage (never synced, never sent anywhere) and opens the report page.
"use strict";

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "airlock:report") return;
  chrome.storage.local
    .set({ report: msg.report })
    .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("report.html"), index: sender.tab ? sender.tab.index + 1 : undefined }))
    .then(() => reply({ ok: true }))
    .catch((e) => reply({ ok: false, error: String(e) }));
  return true;
});
