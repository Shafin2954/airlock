#!/usr/bin/env node
// Airlock Footprint CLI — find the secrets and personal data your AI tools have seen.
// With no arguments it finds Claude Code and Codex transcripts on this machine by itself.
// It never prints a secret in full: every value is shown as a masked preview.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const F = require("./core.js");

process.stdout.on("error", (e) => {
  if (e.code === "EPIPE") process.exit(0);
  throw e;
});

const HELP = `airlock-footprint — see what you've told AI tools

Usage
  footprint                     scan Claude Code + Codex transcripts on this machine
  footprint <path...>           scan files or folders: transcripts (.jsonl), a ChatGPT or
                                Claude data export (.zip / conversations.json)
  footprint sources             list where transcripts were found, and how many

Options
  --since <age>         only sessions active in the last N days/hours (e.g. 7d, 12h)
  --project <text>      only sessions whose working folder contains <text>
  --top <n>             sessions to list (default 10)
  --no-tools            skip what the agent read and ran; scan only your own messages
  --include-assistant   also scan the AI's replies
  --json                machine-readable report (values still masked)
  --md <file>           also write a Markdown report to <file>
  --fail-on-secrets     exit 1 when any secret is found (for scripts and CI)
  -h, --help            show help

Values are never printed in full. If a secret is listed, treat it as exposed and rotate it:
deleting a transcript doesn't un-send what was already sent to the model provider.
`;

function die(msg, code = 2) {
  process.stderr.write(`footprint: ${msg}\n`);
  process.exit(code);
}

function parse(argv) {
  const a = { paths: [], top: 10, tools: true, assistant: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    const next = () => (i + 1 < argv.length ? argv[++i] : die(`missing value for ${x}`));
    if (i === 0 && x === "sources") a.cmd = "sources";
    else if (x === "-h" || x === "--help") a.help = true;
    else if (x === "--since") a.since = age(next());
    else if (x === "--project") a.project = next().toLowerCase();
    else if (x === "--top") a.top = Math.max(0, parseInt(next(), 10) || 0);
    else if (x === "--no-tools") a.tools = false;
    else if (x === "--include-assistant") a.assistant = true;
    else if (x === "--json") a.json = true;
    else if (x === "--md") a.md = next();
    else if (x === "--fail-on-secrets") a.failOnSecrets = true;
    else if (x.startsWith("-")) die(`unknown option ${x}`);
    else a.paths.push(x);
  }
  return a;
}

function age(s) {
  const m = /^(\d+(?:\.\d+)?)\s*([dhw]?)$/i.exec(String(s).trim());
  if (!m) die(`--since wants something like 7d or 12h, not "${s}"`);
  const unit = { h: 3600e3, d: 86400e3, w: 604800e3, "": 86400e3 }[m[2].toLowerCase()];
  return Date.now() - parseFloat(m[1]) * unit;
}

// ---------------------------------------------------------------- discovery

function defaultSources() {
  const home = os.homedir();
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(home, ".claude");
  const codexDir = process.env.CODEX_HOME || path.join(home, ".codex");
  return [
    { name: "Claude Code", dir: path.join(claudeDir, "projects") },
    { name: "Codex", dir: path.join(codexDir, "sessions") },
    { name: "Codex (archived)", dir: path.join(codexDir, "archived_sessions") },
  ];
}

function walk(dir, out, depth = 0) {
  let ents;
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth < 8 && e.name !== "node_modules" && !e.name.startsWith(".")) walk(p, out, depth + 1);
    } else if (/\.(jsonl|json|zip)$/i.test(e.name)) out.push(p);
  }
  return out;
}

function collect(a) {
  if (a.paths.length) {
    const files = [];
    for (const p of a.paths) {
      let st;
      try {
        st = fs.statSync(p);
      } catch {
        die(`no such file or folder: ${p}`);
      }
      if (st.isDirectory()) walk(p, files);
      else files.push(p);
    }
    return [{ name: "Given paths", files }];
  }
  return defaultSources().map((s) => ({ name: s.name, dir: s.dir, files: walk(s.dir, []).filter((f) => /\.jsonl$/i.test(f)) }));
}

async function loadFile(file) {
  const buf = fs.readFileSync(file);
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    const r = await F.load(new Blob([buf]), path.basename(file));
    return r.conversations;
  }
  const r = F.parseJSONText(buf.toString("utf8"), path.basename(file, path.extname(file)));
  return r.source === "generic" ? [] : r.conversations;
}

// ---------------------------------------------------------------- report

const fmtDate = (t) => (t ? new Date(t).toISOString().slice(0, 10) : "—");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const WHERE = { "tool-output": "agent read", "tool-call": "agent ran", message: "you wrote", context: "injected context", attachment: "attachment", "custom-instructions": "custom instructions", "project-doc": "project doc" };

function whereSummary(hits) {
  const w = {};
  for (const h of hits) if (h.kind !== "topic") w[WHERE[h.where] || h.where || "message"] = (w[WHERE[h.where] || h.where || "message"] || 0) + 1;
  return Object.entries(w)
    .sort((x, y) => y[1] - x[1])
    .map(([k, n]) => `${n} ${k}`)
    .join(", ");
}

function shortProject(p) {
  if (!p) return "";
  const home = os.homedir();
  return p.startsWith(home) ? "~" + p.slice(home.length) : p;
}

function textReport(rep, a, sourcesLine) {
  const t = rep.totals;
  const L = [];
  L.push(`Airlock Footprint — ${sourcesLine}`);
  L.push(`${plural(t.conversations, "session")} · ${(t.scannedChars / 1e6).toFixed(1)}M characters scanned${a.tools ? " (your messages + what the agent read and ran)" : " (your messages only)"}`);
  L.push("");
  if (!rep.distinct.length) {
    L.push("Nothing sensitive found. 🎉");
    return L.join("\n");
  }
  const secrets = rep.distinct.filter((d) => d.kind === "secret");
  const other = rep.distinct.filter((d) => d.kind !== "secret");
  if (secrets.length) {
    L.push(`SECRETS — ${plural(secrets.length, "distinct value")}. Treat each as exposed and rotate it:`);
    for (const d of secrets.slice(0, 40)) L.push(`  • ${d.label.padEnd(28)} ${d.preview.padEnd(24)} ${plural(d.count, "time")} in ${plural(d.convs, "session")}`);
    if (secrets.length > 40) L.push(`  …and ${secrets.length - 40} more (use --json for all)`);
    L.push("");
  }
  if (other.length) {
    const by = {};
    for (const d of other) by[d.label] = (by[d.label] || 0) + 1;
    L.push(`Personal data & hidden text — ${Object.entries(by).map(([k, n]) => `${n} × ${k}`).join(", ")}`);
    L.push("");
  }
  const convs = rep.conversations.filter((c) => c.secrets + c.pii + c.hidden > 0).slice(0, a.top);
  if (convs.length) {
    L.push(`Most exposed sessions:`);
    for (const c of convs) {
      L.push(`  ${fmtDate(c.updated)}  ${c.title.slice(0, 70)}`);
      L.push(`              ${[c.secrets && plural(c.secrets, "secret"), c.pii && plural(c.pii, "identifier"), c.hidden && "hidden text"].filter(Boolean).join(", ")} — ${whereSummary(c.hits)}${c.project ? `  [${shortProject(c.project)}]` : ""}`);
    }
    L.push("");
  }
  L.push("Values are masked. Rotating a key is the fix; deleting the transcript is not.");
  return L.join("\n");
}

function mdReport(rep, sourcesLine) {
  const t = rep.totals;
  const L = [`# Airlock Footprint report`, ``, `${sourcesLine}. ${plural(t.conversations, "session")}, generated ${new Date().toISOString().slice(0, 16).replace("T", " ")}.`, ``];
  const secrets = rep.distinct.filter((d) => d.kind === "secret");
  L.push(`## Secrets to rotate (${secrets.length})`, ``);
  for (const d of secrets) L.push(`- [ ] **${d.label}** \`${d.preview}\` — ${plural(d.count, "time")} in ${plural(d.convs, "session")}`);
  if (!secrets.length) L.push(`None found.`);
  L.push(``, `## Sessions`, ``, `| Last active | Session | Secrets | Identifiers | Where | Project |`, `|---|---|---|---|---|---|`);
  for (const c of rep.conversations.filter((c) => c.secrets + c.pii + c.hidden > 0)) {
    L.push(`| ${fmtDate(c.updated)} | ${c.title.replace(/\|/g, "/").slice(0, 70)} | ${c.secrets} | ${c.pii} | ${whereSummary(c.hits)} | ${shortProject(c.project).replace(/\|/g, "/")} |`);
  }
  L.push(``, `Values are masked. A listed secret was sent to the model provider; rotate it.`);
  return L.join("\n") + "\n";
}

// ---------------------------------------------------------------- main

async function main() {
  const a = parse(process.argv.slice(2));
  if (a.help) return process.stdout.write(HELP);
  const sources = collect(a);

  if (a.cmd === "sources") {
    for (const s of sources) process.stdout.write(`${s.name.padEnd(18)} ${String(s.files.length).padStart(5)} files  ${s.dir || ""}\n`);
    return;
  }

  let convs = [];
  const used = [];
  for (const s of sources) {
    if (!s.files.length) continue;
    let n = 0;
    for (const f of s.files) {
      try {
        const cs = await loadFile(f);
        n += cs.length;
        convs.push(...cs);
      } catch (e) {
        process.stderr.write(`footprint: skipped ${f}: ${e.message}\n`);
      }
    }
    if (n) used.push(`${s.name} (${plural(n, "session")})`);
  }
  if (a.since) convs = convs.filter((c) => (c.updated || c.created || 0) >= a.since);
  if (a.project) convs = convs.filter((c) => (c.project || "").toLowerCase().includes(a.project));

  const sourcesLine = used.length ? used.join(", ") : "no transcripts found";
  if (!convs.length) {
    if (a.json) process.stdout.write(JSON.stringify({ sources: used, totals: { conversations: 0 }, distinct: [], conversations: [] }, null, 2) + "\n");
    else process.stdout.write(`Airlock Footprint — ${sourcesLine}.\nNothing to scan${a.since || a.project ? " with these filters" : ""}. Pass a path, or see: footprint sources\n`);
    return;
  }

  const rep = await F.analyze(convs, { includeTools: a.tools, includeAssistant: a.assistant });
  if (a.json) {
    const out = {
      sources: used,
      totals: rep.totals,
      distinct: rep.distinct,
      sessions: rep.conversations
        .filter((c) => c.hits.length)
        .map((c) => ({ id: c.id, title: c.title, source: c.source, project: c.project, updated: c.updated && new Date(c.updated).toISOString(), secrets: c.secrets, identifiers: c.pii, hidden: c.hidden, where: whereSummary(c.hits), hits: c.hits.filter((h) => h.kind !== "topic").map((h) => ({ kind: h.kind, label: h.label, preview: h.preview, where: h.where })) })),
    };
    process.stdout.write(JSON.stringify(out, null, 2) + "\n");
  } else {
    process.stdout.write(textReport(rep, a, sourcesLine) + "\n");
  }
  if (a.md) {
    fs.writeFileSync(a.md, mdReport(rep, sourcesLine), { mode: 0o600 });
    process.stderr.write(`footprint: wrote ${a.md}\n`);
  }
  if (a.failOnSecrets && rep.totals.secrets > 0) process.exit(1);
}

main().catch((e) => die(e.stack || e.message, 2));
