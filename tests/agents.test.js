// Coding-agent transcripts (Claude Code, Codex) in Footprint, and the footprint CLI.
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const F = require("../footprint/core.js");

const j = (...p) => p.join("");
const AWS = j("AKIA", "Z7QK2LM9VB4NC7HJ");
const GH = j("ghp_", "Zx8Kq2Lm9Vb4Nc7Hj3Gf6Ds1Pw5Rt0Ya8Ue2Io");
const STRIPE = j("sk_", "live_", "51Hx7Qm2Lk9Pz4Rt8Vb3Nc6");
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

// ---- synthetic transcripts in the real shapes

function claudeCodeSession(id = "s-1") {
  const base = { sessionId: id, cwd: "/home/dev/shop", version: "2.1.0" };
  return [
    { type: "permission-mode", permissionMode: "default", sessionId: id },
    Object.assign({ type: "user", timestamp: "2026-12-01T10:00:00Z", message: { role: "user", content: "deploy is broken, can you look?" } }, base),
    Object.assign({ type: "assistant", timestamp: "2026-12-01T10:00:05Z", message: { role: "assistant", content: [{ type: "thinking", thinking: "check env" }, { type: "text", text: "Let me read the env file." }, { type: "tool_use", id: "t1", name: "Read", input: { file_path: "/home/dev/shop/.env" } }] } }, base),
    Object.assign({ type: "user", timestamp: "2026-12-01T10:00:06Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "AWS_ACCESS_KEY_ID=" + AWS + "\nSTRIPE_SECRET_KEY=" + STRIPE }] } }, base),
    Object.assign({ type: "assistant", timestamp: "2026-12-01T10:00:09Z", message: { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "Bash", input: { command: "curl -H 'Authorization: token " + GH + "' https://api.github.com/user", description: "check token" } }] } }, base),
    Object.assign({ type: "user", timestamp: "2026-12-01T10:00:10Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: [{ type: "text", text: '{"login":"dev"}' }] }] } }, base),
    Object.assign({ type: "user", isMeta: true, timestamp: "2026-12-01T10:00:11Z", message: { role: "user", content: "<system-reminder>my doctor said</system-reminder>" } }, base),
    { type: "ai-title", aiTitle: "Fix broken deploy", sessionId: id },
    { type: "api-request-blob", sessionId: id, message: { content: [{ type: "text", text: "duplicate " + AWS }] } },
  ];
}

function codexRollout() {
  return [
    { timestamp: "2026-12-02T08:00:00Z", type: "session_meta", payload: { id: "cx-9", timestamp: "2026-12-02T08:00:00Z", cwd: "/work/api" } },
    { timestamp: "2026-12-02T08:00:01Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>cwd /work/api</environment_context>" }] } },
    { timestamp: "2026-12-02T08:00:02Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "why does login fail for jane.roe@corp-mail.io?" }] } },
    { timestamp: "2026-12-02T08:00:03Z", type: "response_item", payload: { type: "function_call", name: "shell", arguments: JSON.stringify({ command: ["bash", "-lc", "cat config/secrets.yml"] }), call_id: "c1" } },
    { timestamp: "2026-12-02T08:00:04Z", type: "response_item", payload: { type: "function_call_output", call_id: "c1", output: JSON.stringify({ output: "github_token: " + GH, metadata: { exit_code: 0 } }) } },
    { timestamp: "2026-12-02T08:00:05Z", type: "event_msg", payload: { type: "token_count", info: null } },
    { timestamp: "2026-12-02T08:00:06Z", type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "The token in secrets.yml is expired." }] } },
  ];
}

function codexLegacy() {
  return [
    { id: "old-1", timestamp: "2025-06-01T08:00:00Z", instructions: null },
    { type: "message", role: "user", content: [{ type: "input_text", text: "hello" }] },
    { type: "function_call_output", call_id: "c", output: "AWS_ACCESS_KEY_ID=" + AWS },
  ];
}

// ---- parsing

test("Claude Code transcript: your words, what the agent read, what it ran", () => {
  const r = F.parseJSONText(jsonl(claudeCodeSession()), "s-1");
  assert.equal(r.source, "claude-code");
  assert.equal(r.conversations.length, 1);
  const c = r.conversations[0];
  assert.equal(c.title, "Fix broken deploy");
  assert.equal(c.project, "/home/dev/shop");
  const kinds = c.messages.map((m) => m.role + "/" + m.kind);
  assert.deepEqual(kinds, ["user/message", "assistant/message", "assistant/tool-call", "tool/tool-output", "assistant/tool-call", "tool/tool-output", "user/context"]);
  assert.ok(c.messages[4].text.startsWith("curl "), "Bash tool calls keep just the command");
  assert.ok(!c.messages.some((m) => m.text.includes("check env")), "thinking is not scanned");
  assert.ok(!c.messages.some((m) => m.text.startsWith("duplicate")), "api-request-blob duplicates are skipped");
});

test("Claude Code: several sessions in one file are kept apart, untitled ones use the first prompt", () => {
  const rows = [...claudeCodeSession("a"), ...claudeCodeSession("b").filter((x) => x.type !== "ai-title")];
  const cs = F.parseJSONText(jsonl(rows), "x").conversations;
  assert.deepEqual(cs.map((c) => c.id).sort(), ["a", "b"]);
  assert.equal(cs.find((c) => c.id === "b").title, "deploy is broken, can you look?");
});

test("Codex rollout (current and legacy formats)", () => {
  const r = F.parseJSONText(jsonl(codexRollout()), "rollout-x");
  assert.equal(r.source, "codex");
  const c = r.conversations[0];
  assert.equal(c.id, "cx-9");
  assert.equal(c.project, "/work/api");
  assert.deepEqual(
    c.messages.map((m) => m.role + "/" + m.kind),
    ["user/context", "user/message", "assistant/tool-call", "tool/tool-output", "assistant/message"]
  );
  assert.equal(c.messages[2].text, "bash -lc cat config/secrets.yml");
  assert.equal(c.messages[3].text, "github_token: " + GH, "JSON-wrapped output is unwrapped");

  const old = F.parseJSONText(jsonl(codexLegacy()), "old");
  assert.equal(old.source, "codex");
  assert.equal(old.conversations[0].id, "old-1");
  assert.equal(old.conversations[0].messages.length, 2);
});

// ---- analysis

test("secrets the agent read or ran are found, and say where they came from", async () => {
  const convs = F.parseJSONText(jsonl(claudeCodeSession()), "s").conversations;
  const rep = await F.analyze(convs);
  const labels = rep.distinct.filter((d) => d.kind === "secret").map((d) => d.label).join(" | ");
  assert.match(labels, /AWS/);
  assert.match(labels, /Stripe/);
  assert.match(labels, /GitHub/);
  const where = new Set(rep.conversations[0].hits.filter((h) => h.kind === "secret").map((h) => h.where));
  assert.ok(where.has("tool-output") && where.has("tool-call"));
  assert.ok(!rep.conversations[0].topics.includes("health"), "injected context doesn't count as something you said");
  const all = JSON.stringify(rep);
  for (const s of [AWS, GH, STRIPE]) assert.ok(!all.includes(s), "a full secret leaked into the report");
});

test("includeTools: false limits the scan to your own messages", async () => {
  const convs = F.parseJSONText(jsonl(claudeCodeSession()), "s").conversations;
  const rep = await F.analyze(convs, { includeTools: false });
  assert.equal(rep.totals.secrets, 0);
});

test("chat exports are unaffected: assistant replies still need includeAssistant", async () => {
  const convs = F.parseJSONText(jsonl(codexRollout()), "r").conversations;
  const reply = convs[0].messages.find((m) => m.role === "assistant" && m.kind === "message");
  reply.text += " email ops@corp-mail.io";
  const rep = await F.analyze(convs, { includeTools: false });
  assert.equal(rep.distinct.filter((d) => d.preview && d.label === "Email address").length, 1, "only the user's email, not the reply's");
});

// ---- CLI

const CLI = path.join(__dirname, "..", "footprint", "cli.js");
function fakeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "fp-"));
  const cc = path.join(home, ".claude", "projects", "-home-dev-shop");
  const cx = path.join(home, ".codex", "sessions", "2026", "12", "02");
  fs.mkdirSync(cc, { recursive: true });
  fs.mkdirSync(cx, { recursive: true });
  fs.writeFileSync(path.join(cc, "s-1.jsonl"), jsonl(claudeCodeSession()));
  fs.writeFileSync(path.join(cx, "rollout-2026-12-02.jsonl"), jsonl(codexRollout()));
  return home;
}
const runCli = (args, home) =>
  spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: "", CODEX_HOME: "" }),
  });

test("footprint CLI finds Claude Code and Codex transcripts by itself", () => {
  const home = fakeHome();
  const src = runCli(["sources"], home);
  assert.match(src.stdout, /Claude Code\s+1 files/);
  assert.match(src.stdout, /Codex\s+1 files/);

  const r = runCli([], home);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Claude Code \(1 session\), Codex \(1 session\)/);
  assert.match(r.stdout, /SECRETS — \d+ distinct values/);
  assert.match(r.stdout, /Fix broken deploy/);
  assert.match(r.stdout, /agent read/);
  for (const s of [AWS, GH, STRIPE]) assert.ok(!r.stdout.includes(s), "CLI printed a full secret");
});

test("footprint CLI: --json, --project, --since, --fail-on-secrets, --md", () => {
  const home = fakeHome();
  const js = JSON.parse(runCli(["--json", "--project", "shop"], home).stdout);
  assert.equal(js.totals.conversations, 1);
  assert.equal(js.sessions[0].source, "claude-code");
  assert.ok(!JSON.stringify(js).includes(GH));

  const none = runCli(["--since", "1h"], home);
  assert.match(none.stdout, /Nothing to scan with these filters/);

  assert.equal(runCli(["--fail-on-secrets"], home).status, 1);

  const md = path.join(home, "report.md");
  runCli(["--md", md], home);
  const text = fs.readFileSync(md, "utf8");
  assert.match(text, /## Secrets to rotate/);
  assert.ok(!text.includes(STRIPE));
});

test("footprint CLI scans explicit paths", () => {
  const home = fakeHome();
  const f = path.join(home, "one.jsonl");
  fs.writeFileSync(f, jsonl(codexLegacy()));
  const r = runCli([f, "--json"], home);
  assert.equal(JSON.parse(r.stdout).totals.secrets, 1);
});

test("redacted copy of a JSONL transcript stays JSONL and loses the secrets", () => {
  const src = jsonl(claudeCodeSession());
  const { json } = F.redactExport(src);
  for (const s of [AWS, GH, STRIPE]) assert.ok(!json.includes(s));
  const lines = json.trim().split("\n");
  assert.equal(lines.length, src.trim().split("\n").length);
  assert.equal(JSON.parse(lines[3]).message.content[0].type, "tool_result");
});
