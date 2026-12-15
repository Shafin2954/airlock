"use strict";
// Renders the last scan. Values are masked by Footprint before they ever reach this page.
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const date = (t) => (t ? new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function render(r) {
  const app = document.getElementById("app");
  if (!r) {
    app.innerHTML = `<h1>No report yet</h1><p class="sub">Open claude.ai or chatgpt.com, click the Airlock icon and choose “Scan my history”.</p>`;
    return;
  }
  const t = r.totals;
  const secrets = r.distinct.filter((d) => d.kind === "secret");
  const other = r.distinct.filter((d) => d.kind !== "secret");
  const topics = (r.topics || []).filter((x) => x.count).sort((a, b) => b.convs - a.convs);
  app.innerHTML = `
    <h1>What you've told ${esc(r.site)}</h1>
    <p class="sub">${plural(t.conversations, "conversation")} scanned on ${esc(date(r.at))} from ${esc(r.host)}${r.partial ? ` (stopped early: ${t.conversations} of ${r.listed})` : ""}. Values are masked; nothing left your browser.</p>
    <div class="tiles">
      <div class="tile ${secrets.length ? "bad" : ""}"><b>${secrets.length}</b><span>secrets to rotate</span></div>
      <div class="tile"><b>${t.identifiers}</b><span>personal identifiers</span></div>
      <div class="tile"><b>${t.hidden}</b><span>hidden-text findings</span></div>
      <div class="tile"><b>${t.withFindings}</b><span>conversations to review</span></div>
    </div>
    ${secrets.length ? `<div class="note"><b>Rotate every key listed below.</b> Deleting the chat doesn't undo it: the text was already sent to the provider.</div>` : ""}
    <h2>Secrets</h2>
    ${secrets.length ? `<table><tr><th>Type</th><th>Value</th><th>Seen</th></tr>${secrets.map((d) => `<tr><td>${esc(d.label)}</td><td><code>${esc(d.preview)}</code></td><td>${plural(d.count, "time")} in ${plural(d.convs, "chat")}</td></tr>`).join("")}</table>` : `<p>None found. 🎉</p>`}
    ${other.length ? `<h2>Personal data & hidden text</h2><table><tr><th>Type</th><th>Value</th><th>Seen</th></tr>${other.slice(0, 200).map((d) => `<tr><td>${esc(d.label)}</td><td><code>${esc(d.preview)}</code></td><td>${plural(d.count, "time")} in ${plural(d.convs, "chat")}</td></tr>`).join("")}</table>` : ""}
    ${topics.length ? `<h2>Sensitive topics you talked about</h2><p>${topics.map((x) => `<span class="chip pii">${esc(x.label)}: ${plural(x.convs, "chat")}</span>`).join(" ")}</p><p class="sub">Keyword-based: expect some misses and some noise.</p>` : ""}
    <h2>Conversations to review</h2>
    ${r.conversations.length ? `<table><tr><th>Conversation</th><th>Found</th><th>Last active</th></tr>${r.conversations.map((c) => {
      const chips = [c.secrets && `<span class="chip secret">${plural(c.secrets, "secret")}</span>`, c.pii && `<span class="chip pii">${plural(c.pii, "identifier")}</span>`, c.hidden && `<span class="chip hidden">hidden text</span>`, ...(c.topics || []).map((x) => `<span class="chip pii">${esc(x)}</span>`)].filter(Boolean).join("");
      const snip = (c.hits.find((h) => h.kind === "secret") || c.hits[0] || {}).snippet;
      return `<tr><td>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>` : esc(c.title)}${snip ? `<div class="snip">${esc(snip)}</div>` : ""}</td><td>${chips}</td><td>${esc(date(c.updated))}</td></tr>`;
    }).join("")}</table>` : `<p>Nothing to review.</p>`}
    <footer><button id="clear">Delete this report</button><span>Stored only in this browser's extension storage.</span></footer>`;
  document.getElementById("clear").addEventListener("click", async () => {
    await chrome.storage.local.remove("report");
    render(null);
  });
}

chrome.storage.local.get("report").then(({ report }) => render(report));
