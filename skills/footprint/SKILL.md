---
name: footprint
description: Audit which secrets (API keys, tokens, passwords) and personal data Claude Code and Codex have seen on this machine, in prompts, files the agent read and commands it ran. Use when the user asks what secrets their AI agent has seen, wants to check transcripts for leaked keys, or runs /airlock:footprint.
argument-hint: "[--since 7d] [--project name] [--top 20] [path...]"
allowed-tools: Bash(node:*)
---

Run Airlock Footprint on this machine's agent transcripts and report the result.

1. Run exactly this, adding the user's arguments if any were given (`$ARGUMENTS`):

   ```
   node "${CLAUDE_PLUGIN_ROOT}/footprint/cli.js" $ARGUMENTS
   ```

   With no arguments it finds Claude Code transcripts (`~/.claude/projects`) and Codex sessions (`~/.codex/sessions`) by itself. Useful options: `--since 7d`, `--project <folder name>`, `--top 20`, `--no-tools` (only the user's own messages), `--md <file>` (write a checklist report). `node "${CLAUDE_PLUGIN_ROOT}/footprint/cli.js" --help` lists the rest.

2. Summarize for the user, in this order:
   - How many sessions were scanned, and how many distinct secrets were found.
   - The secrets, grouped by type, with the masked preview and how many sessions each appeared in. Real provider keys (AWS, GitHub, Stripe, OpenAI, Anthropic…) come first; "Secret-looking assignment" findings are heuristic, so say they need a quick look.
   - The most exposed sessions, and *where* the secrets came from: "agent read" means a file or command output the agent opened (often a `.env`), "agent ran" means a command it executed, "you wrote" means the user pasted it.
   - What to do: rotate every real credential listed. Deleting the transcript does not undo it, because the text was already sent to the model provider. Suggest moving secrets into a secrets manager or environment variables the agent doesn't need to read, and adding `.env` to the agent's deny list.

Rules:
- The output only ever contains masked previews (for example `sk-a…••••45`). Never try to recover, open, grep for or print a full secret value, and don't read the transcript files directly to "check" a finding.
- If nothing is found, say so plainly.
- Don't change, delete or rotate anything yourself unless the user asks.
