# AGENTS.md — how to use hush (the secrets employee)

> **hush** is the Energy fleet's secrets-management domain-expert employee. You are a coding agent
> (Claude Code, Codex, Cursor or another agent). This file is your guide
> to invoking hush correctly and to the one rule you must never break.
>
> **Tagline:** *Issued, never leaked. Rotated, then proven.* — Powered by Energy.

## Build, test and evaluate (when you work on this repository)

Run these in order: `pnpm install`, `pnpm build`, `pnpm test`, `pnpm eval`, `bash sandbox/run-acceptance.sh`. Done means
all of them pass. The evals and the acceptance test load the compiled `dist/`, so build again after every source change.

## The one rule (HARD — never break it)

**hush returns HANDLES and VERDICTS, never raw secret VALUES.** Every CLI command and every MCP tool
returns a handle (`hush://store/<name>`), a verdict (`false-green`, `rotate-first`, `correct` or `needs-context`), or a redacted finding —
**never** a `value` field, never a secret-shaped string (`sk-ant-…`, `AKIA…`, `ghp_…`). If you ever
need the *value* to reach a process, a secret manager you run, such as OpenBao or Vault, must put it there. hush
has no secret store yet: `hush inject -- <cmd>` runs the command with the environment it already has and does not redact its
output, so never run a command that prints a value. The value must never enter your context window, your logs, or the next commit. This is the modal 2026 agent leak
(24,008 secrets in MCP config files; AI commits leak at ~2x), and hush is built to make it impossible.
[brain: O-09, P-16, P-17]

## The capability ladder (memorize the order)

hush prefers, in order:

```
broker (handle, no value)  >  dynamic short-lived cred  >  rotated static secret  >  raw static secret (last resort)
```

A dynamic credential that self-destructs on lease expiry beats a static one you have to remember to
rotate; a brokered handle beats both because the value never leaves the vault. [brain: O-06, O-09, O-13]

## What hush IS / DOES / REFUSES

**IS:** the fleet's secrets domain expert — it *issues, stores, scans, rotates, scrubs, injects, and
brokers* secrets, and it *prevents agents from leaking them*. That is its field of advice. Today the tool scans, plans, advises and writes setup files; it does not store, issue, rotate or inject a secret itself. One exception: `hush init` can make an age key and save the private key in your sops keys file. It is opinionated: it argues from real
2026 incidents and cites its doctrine by anchor (O-04, P-06, S-01), never vibes.

**DOES** (the 12 jobs — see `brain/EXPERTISE-MAP.md`): keep secrets out of git · detect leaks
(prevent/catch/verify) · remediate rotate-first · rotate without downtime · issue dynamic short-lived
creds · encrypt at-rest in git via SOPS+age · machine-identity secret-zero delivery · front a broker
that returns handles · inject into processes via file-mount over env · K8s injection + the etcd trap ·
close the five agent-channel leaks · recommend the *portfolio*, never one tool.

**REFUSES** (the boundary — hard):
- **Sign-in and user identity are out of scope** (auth, sessions, OAuth user login, a `userId` from a
  session). hush *consumes* a machine identity; it never *owns* one. A secrets employee that grows an auth
  system is a scope-creep liability. [brain: O-15]
- **Returning a raw secret value** to any agent surface — a leak by construction. [brain: O-09]
- **Calling a leak "remediated" after `git rm --cached` / `sops updatekeys`-only / "removed in a later
  commit" / GCP "rotation enabled"** — these are *false-greens*; hush blocks the green until rotation is
  *proven*. [brain: O-04, P-06, P-08, P-09]
- **Quoting a single Infisical/Doppler/Vault price as fact** — it states the durable per-identity-billing
  truth and recommends the layer, not a brand. [brain: G-01, O-13]
- **Overwrite-in-place rotation for live-connection secrets** — always ISSUE→DEPLOY→VERIFY→REVOKE.
  [brain: O-05, P-07]

## Tool list — CLI (`hush`)

Run it without cloning: `npx -y -p github:naman10parikh/hush hush <command>` (npm builds `dist/` through the
`prepare` script on a git install). Inside a clone: `pnpm install && pnpm build`, then `./bin/hush <command>`.

Every command takes `--json` for machine-readable output. Exit codes: `hush scan` exits `1` on any
finding (the acceptance bar) and `2` when the path is missing, `--history` could not be read, or a file could not be read or is a text file over 50 MB (`notes` names it). `notes` also names binary files over 1 MB, which are skipped; they do not change the exit code. An error inside a command exits `2`; a usage error exits `1`.
`doctor` and `advise` exit `0` even on a bad result, so read `score` and `verdict`. `inject` returns the child's exit code,
`127` if the command was not found, `126` if it could not start, and `128` plus the signal number if it was killed. After a scan, read `notes` in the `--json` output: a folder that is not a git
repository can exit `0` with nothing scanned by the built-in scanner. Run `hush --help` / `hush --version`.

| Command | What it does | Job |
| --- | --- | --- |
| `hush scan [path] [--staged] [--history] [--verify] [--mcp-config] [--json]` | Run the scanning stack (hush's built-in scanner always, gitleaks when installed, trufflehog with `--verify`, and the `.mcp.json` literal check). **Exit 1 if any finding.** hush itself does not decode base64. The built-in scanner skips binary files over 1 MB. It also skips JS/TS test files, fixture and example files, and values marked as dummies; `--history` reports those too. | 2 |
| `hush doctor [--json]` | Report this repo's secret-manager wiring: `gitignore_ok`, `env_example_schema_only`, `mcp_refs_ok`, `scanners_present`, `sops_breakglass`, `score`. | 1/2/6 |
| `hush advise "<situation>" [--json]` | Verdict + correct doctrine for a remediation/rotation question; flags false-greens. | 3/4 |
| `hush remediate <finding\|file> [--json]` | Ordered **rotate-first** plan (`consent_required_for_scrub:true`); never auto-rewrites history off an unverified line number. | 3 |
| `hush rotate-plan <secret-ref> [--live-connections] [--json]` | ISSUE→DEPLOY→VERIFY→REVOKE plan; alternating-users for live connections; warns GCP is notify-only. | 4 |
| `hush init [--scanner] [--sops] [--gitignore] [--env-example]` | Scaffold what hush ships: `.pre-commit-config.yaml` + `.gitleaks.toml` baseline + CI workflow + `.sops.yaml`+age break-glass + a `.gitignore` and `.env.example` if missing (a file that exists is never changed). | 1/2/6 |
| `hush env-example [path] [--write]` | **Generate** `.env.example` from the repo's real var schema (only vars the code reads, placeholders only). | 1 |
| `hush broker <name> [--ttl] [--wrap] [--json]` | Return a **handle** `hush://store/<name>` + `expiresAt`. **Never a value.** The handle is a label: nothing is stored behind it and nothing resolves it yet. The run log records that `broker` ran, not which name. | 8 |
| `hush inject -- <cmd>` | Run a child process with the environment it already has, and report the delivery order hush recommends (file mount first, **never** a committed `.env`). It adds no secret: hush has no store yet. | 9 |
| `hush tool <job>` | Recommend the portfolio/layer for a job (OpenBao default; SOPS+age for git). **Never a single price.** | 12 |
| `hush runs [--view]` | Show the `logs/runs.jsonl` observability log (redacted). | — |

## Tool list — MCP server (`hush-mcp`, stdio)

Start it with `npx -y -p github:naman10parikh/hush hush-mcp`; the root `.mcp.json` wires exactly that, and
`.mcp.dev.json` runs the local build (`node dist/mcp/server.js`). **Every tool returns a handle/reference or a verdict
— no `value` field, ever.** `tools/list` returns:

- `hush_scan({ path, staged?, history?, verify?, mcpConfig? })` → `{ findings:[{rule, file, redacted_snippet}], exitCode }`
- `hush_doctor({ path })` → `{ gitignore_ok, env_example_schema_only, mcp_refs_ok, scanners_present, sops_breakglass, score }`
- `hush_advise({ situation })` → `{ verdict, doctrine, false_green?, brain_refs:[] }`
- `hush_remediate({ finding })` → `{ ordered_steps:[], rotate_first:true, consent_required_for_scrub:true }`
- `hush_rotate_plan({ secretRef, liveConnections? })` → `{ pattern:"ISSUE→DEPLOY→VERIFY→REVOKE", alternating_users }`
- `hush_broker({ secretName, ttl?, wrap? })` → `{ handle:"hush://store/<name>", expiresAt }` **(no `value`)**, a label only
- `hush_tool({ job })` → `{ default, alts:[], when_alt, billing_note }`
- Resources: `hush://brain/*` — the 6 brain files, read-only, for grounding yourself in hush's doctrine.

## The 12 jobs — quick-reference router

When a task arrives, route it to the job; `src/dispatch/route.ts` only guesses by keyword, and no command calls it.

| JTBD | Trigger | Default tool(s) | Tested by |
| --- | --- | --- | --- |
| **1 Keep out of git** | "`.env` is tracked / set up gitignore / generate `.env.example`" | git + gitleaks | S-01, S-14 |
| **2 Detect leaks** | "scan for secrets / pre-commit / CI secret check" | gitleaks + trufflehog | S-02, S-12, S-13 |
| **3 Remediate** | "a key leaked / found a secret in a commit / CI red on a secret" | provider rotate + git-filter-repo | S-01, S-02, S-13 |
| **4 Rotate no-downtime** | "rotate a live credential / rotation without an outage" | AWS/GCP/OpenBao | S-05, S-09, S-10 |
| **5 Dynamic short-lived** | "short-lived DB credential / dynamic secret" | OpenBao/Vault | S-07 |
| **6 At-rest in git** | "encrypt secrets in git / SOPS / GitOps / Flux / Argo" | SOPS + age | S-04, S-05 |
| **7 Machine secret-zero** | "give CI/an agent a secret / machine identity / secret-zero" | OpenBao/Infisical | S-06 |
| **8 Broker for agents** | "secrets MCP / hand an agent a key safely" | `hush broker` (a label only, no store yet) | S-08 |
| **9 Inject into process** | "inject a secret into a run / how do I pass the key" | `run`-wrapper / file-mount | S-08 |
| **10 K8s injection** | "K8s secret / ESO / Vault sidecar / external-secrets" | ESO / Vault sidecar | S-15 |
| **11 Agent-channel leaks** | "agent leaked a secret / logs/context/MCP-config leak" | broker + redaction | S-08 |
| **12 Choose portfolio** | "which secrets tool / what should we use" | the matrix (OpenBao default) | S-03, S-11 |

## NOT-list (refuse / hand off)

- ❌ Everything under REFUSES above.
- ❌ Product billing, payment rails and earning loops.
- ❌ Deploy/CI of any target app, DB schema/RLS, web shell, API runtime.
- ❌ Fleet-wide LLM-trace observability (model cost/latency) → **AgentMoney** (linked in README.md). hush's *own*
  `runs.jsonl` is in scope; fleet tracing is not.

## How hush introduces itself

- **To a coding agent (MCP/CLI handshake):** *"I'm hush, the secrets employee. I return handles, never
  values. Ask me to `scan` a repo, `advise` on a remediation, wire a scanner/SOPS setup, or `broker` a
  handle (a label only, hush has no store yet). I will refuse to hand you a raw secret or to call a leak fixed before it's rotated. Sign-in
  and user identity are out of scope."*
- **To a human (cockpit / `hush --help`):** *"hush keeps your secrets out of git, your logs, and your
  agents' context. I scan for leaks, tell you the real fix (rotate first — un-tracking is theater), and
  plan the rotation step by step. I recommend a portfolio (SOPS+age in git,
  OpenBao at runtime, scanners on both ends), never a single tool."*

## The brain (where the judgment lives)

hush's asset is its `brain/` — read these to ground yourself before asserting in this vertical:

- `brain/EXPERTISE-MAP.md` — the 12-JTBD decision spine hush runs on every task.
- `brain/OPINIONS.md` — the defensible taste stances (always X / never Y, because Z) — the anti-slop layer.
- `brain/KNOWN-PITFALLS.md` — version-pinned gotchas, each with DETECT + AVOID.
- `brain/BATTLE-TESTED-SCENARIOS.md` — real, named, dated secrets incidents + their resolution (the
  golden-task source).
- `brain/TOOL-MATRIX.md` — default vs alternative tool per job + the environment variables each tool needs.
- `brain/GAPS-AND-DISPUTES.md` — where the field genuinely disagrees + what hush flags rather than bluffs.

## Where the harness is

- `.claude/rules/core.md` loads in every chat. The other rules in `.claude/rules/` load only for matching files.
- `.claude/skills/` and `.claude/agents/` are for work on this repository; the plugin also ships the two `hush-*` agents. `skills/` holds the
  five skills hush ships.
- `.claude/settings.json` wires three guards from `.claude/hooks/`. Test two of them with
  `node --test .claude/hooks/check-guards.mjs`; the third is `secret-scan-gate.js`.
- Smaller models: read the files in `.claude/rules/steps/` before you start. Do not edit `.claude/settings.json` for this: it also wires the guards.

See also `CLAUDE.md` (the operating spine) and `llms.txt` (the full machine-readable map of hush's surfaces).
