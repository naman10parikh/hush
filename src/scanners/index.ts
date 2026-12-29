/**
 * scanners/index.ts — the scanning stack orchestrator behind `hush scan`.
 *
 * Layered (O-03): the built-in offline scanner ALWAYS runs (starvation-proof
 * core); gitleaks/trufflehog augment it when present. Returns merged, redacted
 * findings + an exit code (1 if any finding — the acceptance bar).
 */
import { existsSync, statSync } from "node:fs";
import { builtinScan, type Finding } from "./builtin.js";
import { gitleaksScan } from "./gitleaks.js";
import { trufflehogVerify } from "./trufflehog.js";
import { scanMcpConfig } from "./mcp-config.js";

export interface ScanRequest {
  readonly path: string;
  readonly staged?: boolean;
  readonly history?: boolean;
  readonly verify?: boolean;
  readonly mcpConfig?: boolean;
}

export interface ScanReport {
  readonly findings: readonly Finding[];
  readonly exitCode: number;
  readonly scanners: {
    readonly builtin: boolean;
    readonly gitleaks: boolean;
    readonly trufflehog: boolean;
  };
  readonly notes: readonly string[];
}

/** Run the full scanning stack. */
export function scanRepo(req: ScanRequest): ScanReport {
  const findings: Finding[] = [];
  const notes: string[] = [];

  // 0) Path guard — a secrets scanner must NEVER report a false "all clear" for
  // a path it could not scan (a typo'd path is the most dangerous false-negative
  // — the same false-green class hush exists to prevent). If the path is missing,
  // surface it loudly with a nonzero exit; the caller must not read this as clean.
  if (!existsSync(req.path) || !statSync(req.path).isDirectory()) {
    return {
      findings: [],
      exitCode: 2,
      scanners: { builtin: false, gitleaks: false, trufflehog: false },
      notes: [
        `path not found or not a directory: ${req.path} — nothing scanned (this is NOT an all-clear)`,
      ],
    };
  }

  // 1) Built-in scanner — always (offline, no binary needed).
  const builtin = builtinScan(req.path, { history: req.history, staged: req.staged });
  findings.push(...builtin.findings);
  // If the path exists but is not a git repo, the tracked-files scan saw nothing
  // — say so, so a clean result isn't mistaken for "scanned and safe".
  if (!builtin.scanned_working_tree) {
    notes.push(
      `${req.path} is not a git repository, or git could not list its files — built-in scan inspects git-tracked files, so 0 findings here does NOT mean clean. Run \`git init\` or point at a repo.`,
    );
  } else if (builtin.scanned_untracked_count > 0) {
    // Transparency: the built-in scan also covered untracked-not-ignored files
    // (the about-to-commit surface). Say so, so a clean result is understood to
    // include them — and a finding in one is understood to be uncommitted.
    notes.push(
      `built-in scan also covered ${builtin.scanned_untracked_count} untracked (not gitignored) file(s) — the about-to-commit surface.`,
    );
  }

  if (builtin.unread.length > 0) {
    notes.push(
      `${builtin.unread.length} file(s) could not be read or are over 50 MB, so they were not scanned (this is NOT an all-clear): ${builtin.unread.slice(0, 5).join(", ")}${builtin.unread.length > 5 ? ", ..." : ""}`,
    );
  }

  // Not a failure, or every repository with a large image would exit 2. But the answer says what it did not look into.
  if (builtin.skipped.length > 0) {
    notes.push(
      `not read, because they are binary and over 1 MB: ${builtin.skipped.slice(0, 5).join(", ")}${builtin.skipped.length > 5 ? `, and ${builtin.skipped.length - 5} more` : ""}`,
    );
  }

  // 2) gitleaks (preferred) — protect for staged, detect otherwise.
  const gl = gitleaksScan(req.path, req.staged ? "protect" : "detect");
  findings.push(...gl.findings);
  if (gl.note) notes.push(gl.note);

  // A history scan that was asked for and failed (git log over the buffer, a damaged object) is not a clean
  // history, unless gitleaks detect read it.
  const historyMissed =
    req.history === true &&
    builtin.is_git_repo &&
    !builtin.scanned_history &&
    (req.staged === true || !gl.available || gl.note !== undefined);
  if (historyMissed) {
    notes.push("git history could not be read, so it was not scanned (this is NOT an all-clear)");
  }

  // 3) trufflehog --only-verified (opt-in via --verify).
  let thAvailable = false;
  if (req.verify) {
    const th = trufflehogVerify(req.path);
    findings.push(...th.findings);
    thAvailable = th.available;
    if (th.note) notes.push(th.note);
  }

  // 4) .mcp.json literal-secret check (always, or explicitly via --mcp-config).
  if (req.mcpConfig || req.mcpConfig === undefined) {
    const mcp = scanMcpConfig(req.path);
    findings.push(...mcp.findings);
  }

  // Dedup merged findings across scanners.
  const uniq = new Map<string, Finding>();
  for (const f of findings) {
    uniq.set(`${f.rule}:${f.file}:${f.redacted_snippet}`, f);
  }
  const merged = [...uniq.values()];

  return {
    findings: merged,
    exitCode: merged.length > 0 ? 1 : historyMissed || builtin.unread.length > 0 ? 2 : 0,
    scanners: {
      builtin: builtin.scanned_working_tree,
      gitleaks: gl.available,
      trufflehog: thAvailable,
    },
    notes,
  };
}
