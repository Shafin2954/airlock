// Browser test for the Airlock extension, against fake claude.ai / chatgpt.com pages and APIs
// (Playwright intercepts those hosts, so no real account or network is used).
//   node extension/build.mjs && node tests/extension-e2e.mjs [--shots]
// Needs Playwright with Chromium (npx playwright install chromium).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT = path.join(ROOT, "dist", "airlock-extension");
const SHOTS = process.argv.includes("--shots");

let chromium;
for (const id of ["playwright", process.env.PLAYWRIGHT_PATH].filter(Boolean)) {
  try {
    ({ chromium } = require(id));
    break;
  } catch {}
}
if (!chromium) {
  console.error("Playwright not found. Run: npm i --no-save playwright && npx playwright install chromium");
  process.exit(2);
}
execFileSync(process.execPath, [path.join(ROOT, "extension", "build.mjs")], { stdio: "inherit" });

const j = (...p) => p.join("");
const GH = j("ghp_", "Zx8Kq2Lm9Vb4Nc7Hj3Gf6Ds1Pw5Rt0Ya8Ue2Io");
const AWS = j("AKIA", "Z7QK2LM9VB4NC7HJ");
const OPENAI = j("sk-", "proj-", "Zx8Kq2Lm9Vb4Nc7Hj3Gf6Ds1Pw5Rt0Ya8Ue2IoQw");

let failures = 0;
const check = (ok, name) => {
  console.log((ok ? "  ✔ " : "  ✘ ") + name);
  if (!ok) failures++;
};

const PAGE = `<!doctype html><html><body><h1>fake chat</h1>
<div id="composer" contenteditable="true" style="min-height:40px;border:1px solid #999"></div>
<textarea id="ta" rows="3" cols="60"></textarea></body></html>`;

const claudeConvs = {
  c1: { uuid: "c1", name: "Fix my deploy", created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:05:00Z", chat_messages: [
    { sender: "human", created_at: "2026-11-01T10:00:00Z", text: "", content: [{ type: "text", text: "here is my env: AWS_ACCESS_KEY_ID=" + AWS }], attachments: [] },
    { sender: "assistant", created_at: "2026-11-01T10:00:05Z", text: "", content: [{ type: "text", text: "Rotate that key." }], attachments: [] },
  ] },
  c2: { uuid: "c2", name: "Recipes", created_at: "2026-11-02T10:00:00Z", updated_at: "2026-11-02T10:05:00Z", chat_messages: [
    { sender: "human", created_at: "2026-11-02T10:00:00Z", text: "What can I cook with lentils?", content: [], attachments: [] },
  ] },
};

const gptConvs = {
  g1: { title: "Debug API", create_time: 1762000000, update_time: "2026-11-03T10:00:00Z", mapping: {
    a: { message: { author: { role: "user" }, create_time: 1762000001, content: { content_type: "text", parts: ["my key is " + OPENAI] } } },
  } },
};

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

const requests = [];
// Playwright's Chromium loads the extension from the command line. Branded Chrome ignores
// --load-extension, so with CHROME_PATH set (your installed Chrome) it's loaded over DevTools.
const CHROME = process.env.CHROME_PATH;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "airlock-ext-"));
const ctx = await chromium.launchPersistentContext(
  userDir,
  CHROME
    ? { executablePath: CHROME, headless: true, ignoreDefaultArgs: ["--disable-extensions"], args: ["--enable-unsafe-extension-debugging"] }
    : { channel: "chromium", headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] }
);
let extId;
if (CHROME) {
  const cdp = await ctx.browser().newBrowserCDPSession();
  ({ id: extId } = await cdp.send("Extensions.loadUnpacked", { path: EXT }));
} else {
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  extId = new URL(sw.url()).host;
}
console.log(`browser: ${CHROME ? "installed Chrome (" + CHROME + ")" : "Playwright Chromium"} · extension ${extId}`);
ctx.on("request", (r) => requests.push(r.url()));

let rateLimited = false;
await ctx.route("https://claude.ai/**", (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === "/api/organizations") return json(route, [{ uuid: "org1", capabilities: ["chat"] }]);
  const m = /^\/api\/organizations\/org1\/chat_conversations(?:\/(\w+))?$/.exec(u.pathname);
  if (m && !m[1]) return json(route, u.searchParams.get("offset") === "0" ? Object.values(claudeConvs).map(({ chat_messages, ...rest }) => rest) : []);
  if (m && m[1]) {
    if (m[1] === "c2" && !rateLimited) {
      rateLimited = true; // first fetch is rate limited: the scan must retry
      return route.fulfill({ status: 429, headers: { "retry-after": "0.2" }, body: "slow down" });
    }
    return json(route, claudeConvs[m[1]]);
  }
  return route.fulfill({ status: 200, contentType: "text/html", body: PAGE });
});
await ctx.route("https://chatgpt.com/**", (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === "/api/auth/session") return json(route, { accessToken: "test-token" });
  if (u.pathname.startsWith("/backend-api/")) {
    if (route.request().headers().authorization !== "Bearer test-token") return json(route, { detail: "no auth" }, 401);
    if (u.pathname === "/backend-api/conversations") return json(route, { items: u.searchParams.get("offset") === "0" ? [{ id: "g1", title: "Debug API" }] : [], total: 1 });
    const m = /^\/backend-api\/conversation\/(\w+)$/.exec(u.pathname);
    if (m) return json(route, gptConvs[m[1]]);
  }
  return route.fulfill({ status: 200, contentType: "text/html", body: PAGE });
});

// an extension page has the chrome.tabs API, standing in for the toolbar popup
const ctl = await ctx.newPage();
await ctl.goto(`chrome-extension://${extId}/popup.html`);
const page = await ctx.newPage();
await page.goto("https://claude.ai/new");
await page.waitForTimeout(800);

// ---- paste guard
console.log("paste guard");
async function paste(sel, text) {
  await page.evaluate(
    ([sel, text]) => {
      const el = document.querySelector(sel);
      el.focus();
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    [sel, text]
  );
}
await paste("#composer", "please debug: token " + GH);
const box = page.locator("airlock-ui .box");
await box.waitFor({ timeout: 3000 });
check((await box.innerText()).includes("held this paste"), "a paste with a secret is held");
check(!(await box.innerText()).includes(GH), "the warning shows only a masked preview");
if (SHOTS) await page.screenshot({ path: path.join(ROOT, "docs", "screenshots", "extension-paste.png") });
await page.locator('airlock-ui button[data-action="redacted"]').click();
const composer = await page.locator("#composer").innerText();
check(composer.includes("[GITHUB_TOKEN_1]") && !composer.includes(GH), "“Paste redacted” inserts placeholders, not the token");

await paste("#composer", "just a normal question about lentils");
check((await page.locator("#composer").innerText()).includes("lentils") || (await page.locator("airlock-ui").count()) === 0, "clean pastes go through untouched");

// ---- send guard
console.log("send guard");
await page.fill("#ta", "connect with " + AWS);
await page.focus("#ta");
await page.keyboard.press("Enter");
await box.waitFor({ timeout: 3000 });
check((await box.innerText()).startsWith("Send a secret"), "Enter with a secret in the box asks first");
await page.locator('airlock-ui button[data-action="redact"]').click();
const ta = await page.inputValue("#ta");
check(ta.includes("[AWS_KEY_1]") || (ta.includes("[") && !ta.includes(AWS)), "“Redact” rewrites the message box");

// ---- history scan, Claude
async function startScan(host) {
  return ctl.evaluate(async (host) => {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) {
      try {
        const r = await chrome.tabs.sendMessage(t.id, { type: "airlock:ping" });
        if (r && r.site === host) return chrome.tabs.sendMessage(t.id, { type: "airlock:scan" });
      } catch {}
    }
    return { ok: false, error: "no tab" };
  }, host);
}
console.log("history scan: Claude");
let reportPagePromise = ctx.waitForEvent("page", { timeout: 15000 });
check((await startScan("Claude")).started === true, "popup message starts a scan");
let rp = await reportPagePromise;
await rp.waitForSelector("h1");
let txt = await rp.innerText("body");
check(/What you've told Claude/.test(txt), "report tab opens");
check(/1\s*secrets to rotate/.test(txt.replace(/\n/g, " ")), "finds the AWS key in a conversation (after a 429 retry)");
check(txt.includes("Fix my deploy") && !txt.includes(AWS), "lists the conversation; key stays masked");
check((await rp.locator('a[href="https://claude.ai/chat/c1"]').count()) === 1, "links straight to the chat to delete it");
if (SHOTS) {
  await rp.setViewportSize({ width: 1100, height: 900 });
  await rp.screenshot({ path: path.join(ROOT, "docs", "screenshots", "extension-report.png"), fullPage: true });
}
await rp.close();

// ---- history scan, ChatGPT
console.log("history scan: ChatGPT");
await page.goto("https://chatgpt.com/");
await page.waitForTimeout(800);
reportPagePromise = ctx.waitForEvent("page", { timeout: 15000 });
await startScan("ChatGPT");
rp = await reportPagePromise;
await rp.waitForSelector("h1");
txt = await rp.innerText("body");
check(/What you've told ChatGPT/.test(txt) && /OpenAI/i.test(txt) && !txt.includes(OPENAI), "ChatGPT scan finds the OpenAI key, masked");

// ---- report can be deleted
await rp.locator("#clear").click();
check((await rp.innerText("body")).includes("No report yet"), "report can be deleted");

// ---- no traffic anywhere but the chat sites themselves
const hosts = new Set(requests.map((u) => new URL(u).protocol + "//" + new URL(u).host));
const strangers = [...hosts].filter((h) => !/^https:\/\/(claude\.ai|chatgpt\.com)$|^chrome-extension:|^data:|^blob:/.test(h) && !(CHROME && /\.(google|googleapis|gstatic|gvt1)\.com$/.test(new URL(h).host)));
check(strangers.length === 0, "no requests to any other host" + (strangers.length ? ": " + strangers.join(", ") : ""));

await ctx.close();
fs.rmSync(userDir, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed` : "\nall extension checks passed");
process.exit(failures ? 1 : 0);
