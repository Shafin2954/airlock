/*!
 * Airlock extension: read your own chat history from the site you're signed in to.
 * Runs as a content script on claude.ai / chatgpt.com and only ever calls that same site,
 * with your existing session, the same way the site's own web app does. Nothing else.
 *
 * These are the sites' internal web-app endpoints. They're undocumented and can change; when
 * one does, the scan fails with a clear message and the paste guard keeps working.
 * MIT License.
 */
(function (root) {
  "use strict";

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  class ScanError extends Error {}

  // fetch JSON from the current origin, with retries for rate limits and server hiccups
  async function getJSON(url, headers, signal) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { credentials: "include", headers: Object.assign({ accept: "application/json" }, headers || {}), signal });
      if (res.ok) return res.json();
      if (res.status === 401 || res.status === 403) throw new ScanError("You don't seem to be signed in (HTTP " + res.status + "). Sign in, reload the page and try again.");
      if ((res.status === 429 || res.status >= 500) && attempt < 5) {
        const ra = parseFloat(res.headers.get("retry-after"));
        await sleep(Number.isFinite(ra) ? ra * 1000 : 1000 * 2 ** attempt);
        continue;
      }
      throw new ScanError("The site answered HTTP " + res.status + " for " + new URL(url, location.href).pathname + ". Its internal API may have changed.");
    }
  }

  // run fn over items, `limit` at a time, reporting progress; stops early when signal aborts
  async function pool(items, limit, fn, onProgress, signal) {
    const out = new Array(items.length);
    let next = 0;
    let done = 0;
    async function worker() {
      while (next < items.length && !(signal && signal.aborted)) {
        const i = next++;
        try {
          out[i] = await fn(items[i]);
        } catch (e) {
          if (e instanceof ScanError || (signal && signal.aborted)) throw e;
          out[i] = null; // one broken conversation shouldn't sink the scan
        }
        done++;
        if (onProgress) onProgress(done, items.length);
        await sleep(120);
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    } catch (e) {
      if (!(signal && signal.aborted)) throw e;
    }
    return out.filter(Boolean);
  }

  // ---------------------------------------------------------------- Claude

  const claude = {
    id: "claude",
    name: "Claude",
    async list(signal) {
      const orgs = await getJSON("/api/organizations", null, signal);
      if (!Array.isArray(orgs) || !orgs.length) throw new ScanError("Couldn't find your Claude organization. Are you signed in?");
      const chatOrgs = orgs.filter((o) => !Array.isArray(o.capabilities) || o.capabilities.includes("chat"));
      const all = [];
      for (const org of chatOrgs.length ? chatOrgs : orgs) {
        const seen = new Set();
        for (let offset = 0; ; offset += 100) {
          const page = await getJSON(`/api/organizations/${org.uuid}/chat_conversations?limit=100&offset=${offset}`, null, signal);
          const items = Array.isArray(page) ? page : (page && (page.data || page.conversations)) || [];
          const fresh = items.filter((c) => c && c.uuid && !seen.has(c.uuid));
          fresh.forEach((c) => seen.add(c.uuid));
          all.push(...fresh.map((c) => ({ org: org.uuid, id: c.uuid, title: c.name, updated: c.updated_at })));
          if (items.length < 100 || !fresh.length) break;
        }
      }
      return all;
    },
    async fetch(item, signal) {
      return getJSON(`/api/organizations/${item.org}/chat_conversations/${item.id}?tree=True&rendering_mode=messages&render_all_tools=true`, null, signal);
    },
    // the API returns the same shape as the official export's conversations.json
    parse(list, F) {
      return F.parseClaude(list);
    },
  };

  // ---------------------------------------------------------------- ChatGPT

  const secs = (t) => (typeof t === "number" ? t : t ? Date.parse(t) / 1000 : null);

  const chatgpt = {
    id: "chatgpt",
    name: "ChatGPT",
    token: null,
    async auth(signal) {
      if (this.token) return { authorization: "Bearer " + this.token };
      const s = await getJSON("/api/auth/session", null, signal);
      if (!s || !s.accessToken) throw new ScanError("You don't seem to be signed in to ChatGPT. Sign in, reload and try again.");
      this.token = s.accessToken;
      return { authorization: "Bearer " + this.token };
    },
    async list(signal) {
      const h = await this.auth(signal);
      const all = [];
      const seen = new Set();
      for (let offset = 0; ; offset += 100) {
        const page = await getJSON(`/backend-api/conversations?offset=${offset}&limit=100&order=updated`, h, signal);
        const items = (page && page.items) || [];
        const fresh = items.filter((c) => c && c.id && !seen.has(c.id));
        fresh.forEach((c) => seen.add(c.id));
        all.push(...fresh.map((c) => ({ id: c.id, title: c.title, updated: c.update_time })));
        if (items.length < 100 || !fresh.length || (page.total && all.length >= page.total)) break;
      }
      return all;
    },
    async fetch(item, signal) {
      const c = await getJSON(`/backend-api/conversation/${item.id}`, await this.auth(signal), signal);
      if (c) {
        c.conversation_id = c.conversation_id || item.id;
        c.create_time = secs(c.create_time);
        c.update_time = secs(c.update_time);
      }
      return c;
    },
    // same shape as the official export's conversations.json
    parse(list, F) {
      return F.parseChatGPT(list);
    },
  };

  function detect(host) {
    if (/(^|\.)claude\.ai$/.test(host)) return claude;
    if (/(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/.test(host)) return chatgpt;
    return null;
  }

  root.AirlockSites = { detect, pool, getJSON, ScanError, claude, chatgpt };
})(typeof self !== "undefined" ? self : this);
