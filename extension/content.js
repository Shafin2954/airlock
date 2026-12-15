/*!
 * Airlock extension content script (claude.ai, chatgpt.com).
 *  1. Paste guard: a paste that contains a secret or hidden text is held until you choose.
 *  2. Send guard: pressing Enter with a secret in the message box asks first.
 *  3. History scan: reads your conversations from this site and audits them with Footprint.
 * Uses Airlock Scrub's engine; nothing is sent anywhere except this site's own API, for the scan.
 * MIT License.
 */
(function () {
  "use strict";
  const S = self.ScrubCore;
  const F = self.FootprintCore;
  const Sites = self.AirlockSites;
  if (!S || window.__airlock) return;
  window.__airlock = true;

  const GUARD_OPTS = { kinds: ["secret", "hidden"] };
  const settings = { pasteGuard: true, sendGuard: true };
  try {
    chrome.storage.sync.get(settings).then((v) => Object.assign(settings, v)).catch(() => {});
    chrome.storage.onChanged.addListener((ch) => {
      for (const k of Object.keys(ch)) if (k in settings) settings[k] = ch[k].newValue;
    });
  } catch {}

  // ---------------------------------------------------------------- UI (shadow DOM, isolated from the page)

  let host, shadow;
  function ui() {
    if (shadow && host.isConnected) return shadow;
    host = document.createElement("airlock-ui");
    host.style.cssText = "all: initial; position: fixed; z-index: 2147483647; left: 50%; bottom: 24px; transform: translateX(-50%);";
    shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>
      :host { all: initial; }
      .box { font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1c1b18; background: #fff;
             border: 1px solid #dedad0; border-left: 4px solid #c2410c; border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.18);
             padding: 14px 16px; width: min(560px, 92vw); box-sizing: border-box; }
      @media (prefers-color-scheme: dark) { .box { background: #1b1b19; color: #f0eee8; border-color: #45433b; border-left-color: #fb923c; } code { background: #2f2e29 !important; } }
      h3 { margin: 0 0 6px; font-size: 15px; }
      ul { margin: 6px 0 10px; padding-left: 18px; }
      code { font: 12.5px ui-monospace, Menlo, Consolas, monospace; background: #efede6; padding: 1px 5px; border-radius: 5px; }
      .row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
      button { font: inherit; border-radius: 8px; padding: 6px 12px; cursor: pointer; border: 1px solid #c9c4b6; background: transparent; color: inherit; }
      button.primary { background: #c2410c; border-color: #c2410c; color: #fff; }
      .muted { opacity: .7; font-size: 12.5px; }
      progress { width: 100%; margin: 8px 0; }
    </style><div class="box" role="alertdialog" aria-live="assertive"></div>`;
    document.documentElement.appendChild(host);
    return shadow;
  }
  function closeUI() {
    if (host) host.remove();
    host = shadow = null;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  function panel(html, buttons) {
    const box = ui().querySelector(".box");
    box.innerHTML = html + `<div class="row"></div>`;
    const row = box.querySelector(".row");
    for (const b of buttons || []) {
      const el = document.createElement("button");
      el.textContent = b.label;
      if (b.primary) el.className = "primary";
      el.dataset.action = b.id || b.label;
      el.addEventListener("click", (e) => {
        e.preventDefault();
        b.run();
      });
      row.appendChild(el);
    }
    const first = row.querySelector("button.primary") || row.querySelector("button");
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 0);
    return box;
  }
  function findingList(findings) {
    const seen = new Set();
    const items = [];
    for (const f of findings) {
      const k = f.label + S.preview(f);
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(`<li>${esc(f.label)} <code>${esc(S.preview(f))}</code></li>`);
    }
    return `<ul>${items.slice(0, 6).join("")}${items.length > 6 ? `<li>…and ${items.length - 6} more</li>` : ""}</ul>`;
  }
  function what(findings) {
    const n = findings.filter((f) => f.kind === "secret").length;
    const h = findings.length - n;
    return [n && (n === 1 ? "a secret" : n + " secrets"), h && "hidden text that could be a prompt injection"].filter(Boolean).join(" and ");
  }

  // ---------------------------------------------------------------- editing helpers

  const isEditable = (el) => el && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|url|email)?$/i.test(el.type)));
  function editableFrom(t) {
    for (let el = t; el && el !== document; el = el.parentNode) if (isEditable(el)) return el.isContentEditable ? el.closest("[contenteditable]:not([contenteditable=false])") || el : el;
    return null;
  }
  function textOf(el) {
    return el.isContentEditable ? el.innerText : el.value;
  }
  function insert(el, text) {
    el.focus();
    if (document.execCommand("insertText", false, text)) return;
    // fallback for fields that ignore execCommand
    if (!el.isContentEditable) {
      const s = el.selectionStart ?? el.value.length;
      const e = el.selectionEnd ?? el.value.length;
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
      setter.call(el, el.value.slice(0, s) + text + el.value.slice(e));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  function replaceAll(el, text) {
    el.focus();
    if (el.isContentEditable) {
      const r = document.createRange();
      r.selectNodeContents(el);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } else el.select();
    insert(el, text);
  }

  // ---------------------------------------------------------------- 1. paste guard

  document.addEventListener(
    "paste",
    (e) => {
      if (!settings.pasteGuard) return;
      const target = editableFrom(e.target);
      if (!target) return;
      const text = e.clipboardData && e.clipboardData.getData("text/plain");
      if (!text) return;
      const findings = S.scan(text, GUARD_OPTS);
      if (!findings.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const redacted = S.redact(text, GUARD_OPTS, S.createVault()).text;
      panel(
        `<h3>Airlock held this paste: it contains ${esc(what(findings))}</h3>${findingList(findings)}
         <div class="muted">“Paste redacted” swaps each value for a placeholder like <code>[GITHUB_TOKEN_1]</code>, so you can still ask about the code.</div>`,
        [
          { id: "cancel", label: "Cancel", run: () => (closeUI(), target.focus()) },
          { id: "anyway", label: "Paste anyway", run: () => (closeUI(), insert(target, text)) },
          { id: "redacted", label: "Paste redacted", primary: true, run: () => (closeUI(), insert(target, redacted)) },
        ]
      );
    },
    true
  );

  // ---------------------------------------------------------------- 2. send guard (Enter)

  let approved = null; // text the user chose to send anyway
  document.addEventListener(
    "keydown",
    (e) => {
      if (!settings.sendGuard || e.key !== "Enter" || e.shiftKey || e.isComposing || e.altKey) return;
      const target = editableFrom(e.target);
      if (!target) return;
      const text = textOf(target) || "";
      if (!text.trim() || text === approved) return;
      const findings = S.scan(text, GUARD_OPTS);
      if (!findings.length) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      panel(`<h3>Send ${esc(what(findings))} to ${esc(location.hostname)}?</h3>${findingList(findings)}`, [
        { id: "cancel", label: "Edit message", run: () => (closeUI(), target.focus()) },
        { id: "anyway", label: "Send anyway", run: () => ((approved = text), closeUI(), target.focus()) },
        { id: "redact", label: "Redact", primary: true, run: () => (closeUI(), replaceAll(target, S.redact(text, GUARD_OPTS, S.createVault()).text)) },
      ]);
    },
    true
  );

  // ---------------------------------------------------------------- 3. history scan

  let scanning = null;

  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  async function scanHistory() {
    const site = Sites.detect(location.hostname);
    if (!site) return { ok: false, error: "Open claude.ai or chatgpt.com first." };
    if (scanning) return { ok: false, error: "A scan is already running in this tab." };
    const ctl = new AbortController();
    scanning = ctl;
    const status = (html, buttons) => panel(`<h3>Airlock: scanning your ${esc(site.name)} history</h3>${html}`, buttons);
    const stopBtn = [{ id: "stop", label: "Stop and show what's loaded", run: () => ctl.abort() }];
    try {
      status(`<div class="muted">Listing conversations…</div>`, stopBtn);
      const list = await site.list(ctl.signal);
      if (!list.length) {
        panel(`<h3>No conversations found on ${esc(site.name)}.</h3>`, [{ label: "Close", primary: true, run: closeUI }]);
        return { ok: true, conversations: 0 };
      }
      const box = status(`<progress max="${list.length}" value="0"></progress><div class="muted" id="n">0 of ${list.length} conversations</div>`, stopBtn);
      const raw = await Sites.pool(
        list,
        3,
        (it) => site.fetch(it, ctl.signal),
        (d, t) => {
          box.querySelector("progress").value = d;
          box.querySelector("#n").textContent = `${d} of ${t} conversations · read only from ${location.hostname}`;
        },
        ctl.signal
      );
      status(`<div class="muted">Analysing ${raw.length} conversations…</div>`);
      const convs = site.parse(raw, F);
      const rep = await F.analyze(convs);
      const report = {
        site: site.name,
        host: location.hostname,
        at: Date.now(),
        partial: ctl.signal.aborted,
        listed: list.length,
        totals: rep.totals,
        distinct: rep.distinct,
        topics: rep.topics,
        conversations: rep.conversations.filter((c) => c.hits.length).map((c) => Object.assign({}, c, { hits: c.hits.slice(0, 50) })),
      };
      const exportName = `${site.id}-conversations-${new Date().toISOString().slice(0, 10)}.json`;
      panel(
        `<h3>Scan ${report.partial ? "stopped" : "done"}: ${rep.totals.secrets} secrets, ${rep.totals.identifiers} identifiers in ${raw.length} conversations</h3>
         <div class="muted">The report opens in a new tab. You can also save the conversations as an export-format file to open in the Airlock Footprint page (for a redacted copy).</div>`,
        [
          { id: "save", label: "Save conversations (.json)", run: () => download(exportName, JSON.stringify(raw)) },
          { id: "close", label: "Close", primary: true, run: closeUI },
        ]
      );
      await chrome.runtime.sendMessage({ type: "airlock:report", report });
      return { ok: true, conversations: raw.length, secrets: rep.totals.secrets };
    } catch (e) {
      const msg = e instanceof Sites.ScanError ? e.message : "The scan failed: " + (e && e.message ? e.message : e);
      panel(`<h3>Airlock couldn't finish the scan</h3><div>${esc(msg)}</div>`, [{ label: "Close", primary: true, run: closeUI }]);
      return { ok: false, error: msg };
    } finally {
      scanning = null;
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!msg) return;
    if (msg.type === "airlock:ping") {
      const site = Sites.detect(location.hostname);
      reply({ ok: true, site: site && site.name, scanning: !!scanning });
      return;
    }
    if (msg.type === "airlock:scan") {
      scanHistory();
      reply({ ok: true, started: true });
    }
  });

})();
