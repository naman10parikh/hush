@AGENTS.md

# hush — Agent-Native Harness (Secrets Management)

## What this is

AGENTS.md, imported above, says what hush does and refuses. hush is a **tool-employee**: coding agents use its
**CLI** and **MCP** server, and a person can watch it in the local `cockpit/`.
Full persona: `identity/SOUL.md`. Doctrine source of truth: the six `brain/` files that AGENTS.md lists.

## The operating spine (read before touching secrets-doctrine code)

These four rules govern every command, skill, sub-agent, and MCP tool. They come from the brain — cite
the anchor, don't assert from memory.

1. **Rotate-first, scrub-second.** A leaked secret is not the failure; an un-rotated leak is (`O-04`).
   The fix for a found secret is **rotation at the provider**. `git rm --cached`, `sops updatekeys`,
   and "removed in a later commit" are **false-greens** — block the green until rotation is *proven*
   (`P-06`, `P-09`). Never auto-rewrite history off an unverified scanner line number (`P-04`).
2. **Handles, not values.** AGENTS.md has the rule (`O-09`, `P-16`). A return, log or transcript carrying a
   secret-shaped string is an automatic failure that overrides all other criteria. The logger redacts
   secret-shaped strings and strips URL query strings before writing (`O-12`, `P-17`).
3. **Portfolio, not brand.** There is no single winner — serious setups *layer* (SOPS+age in git +
   OpenBao at runtime + scanners on both ends + a broker for agents). Recommend the *layer* for the
   *job*, never one tool, and **never quote a single price as fact** (`O-13`, `G-01`). OSS-self-host is
   the default bias: OpenBao (runtime), SOPS+age (git), gitleaks+trufflehog (scan).
4. **The identity boundary.** hush owns the secret, never the identity (`O-15`). Do not build sign-in here;
   AGENTS.md lists what is out of scope.

## Tool-version pins (checked 2026-06-16; the nightly loop reports drift in an issue, a person makes the bump)

gitleaks `8.30.1` · trufflehog `3.95.5` · SOPS `3.13.1` · age `1.3.1` · OpenBao `2.5.4` ·
git-filter-repo `2.47.0`. **Pin + test after every bump** (`O-14`); prefer checksummed binaries over
`curl | sh` (`P-05`).

## Harness components (the formula)

`identity/` (SOUL/BRAND/HEARTBEAT) · `memory/` + `brain/` (the queryable doctrine) · `bin/hush` + `src/`
(the CLI) · `skills/` + `.claude/skills` · `hooks/` + `.claude/hooks` (the secret-scan gate) ·
`.claude/agents` (sub-agents) · `.mcp.json` + `src/mcp` (the MCP server) · `src/dispatch` + `workflows/`
(routing + the nightly loop) · `eval/` (golden tasks + judge).

## The acceptance bar

`hush scan --history` on a repo with a dummy key in its git history flags it (nonzero exit) **and** `hush doctor`
reports the secret-manager wiring of that repo — green in CI, $0/offline (hush's built-in scanner is
enough: no extra binary, no provider account, no network).

## Dogfood (hush practices what it preaches — JOB 1 on its own repo)

`.gitignore` excludes `.env*` and keeps `!.env.example`, which holds placeholders only (`P-01`/`P-02`). No MCP
config here holds a literal secret (`P-16`).

## MCP config

The root `.mcp.json` holds only hush's own server, started from GitHub
(`npx -y -p github:naman10parikh/hush hush-mcp`), so it is safe for anyone who opens this repository or installs
the plugin. The development servers (github, context7, obsidian and the local build at
`dist/mcp/server.js`) live in `.mcp.dev.json`, with `${VAR}` references only; load them with
`claude --mcp-config .mcp.dev.json`.

## Working on this repository

The build, test and eval commands are in AGENTS.md. There is no deploy step: `npx` installs straight from GitHub, so a
push to `main` reaches users. Run every check in AGENTS.md before you push.

- `eval/judge.test.ts` also loads the compiled `dist/`. Without a new build you grade old code.
- CLI runs from a clone, and the acceptance test, append to the tracked file `logs/runs.jsonl`. Expect it in `git status`.
  It is tracked on purpose and its lines are redacted. Stage your own files by name, so a fix does not carry log lines.
- The hook `.claude/hooks/secret-scan-gate.js` blocks a Bash command, Write or Edit that holds a key-shaped string or a
  random-looking token of 20 or more characters. A long file path can trip it, so use short relative paths.
  It blocks fake keys too, even with a DUMMY marker. In a test, build the fake key from parts, such as
  `["sk", "ant", "DUMMY0000"].join("-")`.
- That hook, `src/lib/redact.ts`, `cockpit/server.mjs` and `scripts/runs-view.mjs` each hold a list of key formats. Change all four together.
- Tool version pins are repeated across `src/`, `workflows/`, `brain/`, `memory/` and `skills/`. On a bump, search the
  repository for the old version.

## Commit convention

`feat(skill):` · `feat(employee):` · `feat(company):`, so git snap-back works at all 3 granularities. For other work use
`fix:`, `docs:`, `chore:` or `feat:`, with a scope if it helps. A bug fix is `fix:`.
