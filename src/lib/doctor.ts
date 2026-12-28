/**
 * doctor.ts — the secret-manager wiring report behind `hush doctor` (PLAN §4;
 * the second half of the acceptance test). Checks the cwd repo's hygiene against
 * hush's doctrine (JOB 1/2/6) and returns a structured, scored report.
 *
 * All checks are file-level and offline. No secret value is ever read into the
 * report (it reports BOOLEANS about wiring, never values — O-09).
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { scanText } from "../scanners/builtin.js";
import { scanMcpConfig } from "../scanners/mcp-config.js";
import { GITLEAKS_PINNED_VERSION } from "../scanners/gitleaks.js";

export interface DoctorReport {
  /** .gitignore excludes .env* AND keeps !.env.example (O-01/P-01). */
  readonly gitignore_ok: boolean;
  /** .env.example exists, is NOT a stale superset (no foreign-product keys, O-02), and holds no real key (S-14). */
  readonly env_example_schema_only: boolean;
  /** .mcp.json uses ${VAR} refs, no literal secret (P-16). */
  readonly mcp_refs_ok: boolean;
  /** a scanner config (.gitleaks.toml / .pre-commit-config.yaml) is present. */
  readonly scanners_present: boolean;
  /** every rule in .sops.yaml lists ≥2 recipients (break-glass, O-07/S-04). */
  readonly sops_breakglass: boolean;
  /** 0..1 hygiene score (fraction of checks passed). */
  readonly score: number;
  /** human-readable gaps, each citing the brain anchor. */
  readonly gaps: readonly string[];
  readonly recommended_pin: string;
}

function read(path: string): string | null {
  try {
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  } catch {
    return null;
  }
}

/**
 * What git does with `name`: the last line that matches it wins, and an indented line is about another name.
 * `[ab]` is read as any one character and `\x` as x. That is loose, so such a line never brings the `hoped` answer.
 */
function gitIgnores(gitignore: string, name: string, hoped: boolean): boolean {
  let ignored = false;
  for (const line of gitignore.replace(/^\u{feff}/u, "").split(/\r?\n/)) {
    if (line.startsWith("#") || line.length > 300) continue; // a line that long is not about a short name
    const [, keep, glob = ""] = /^(!?)\/?(?:\*\*\/)*(.*?) *$/.exec(line) ?? [];
    const loose = glob.replace(/\[[!^]?\]?[^\]]*\]+/g, "?").replace(/\\(.)/g, "$1");
    if (!glob || (loose !== glob && (keep === "") === hoped)) continue;
    const pattern = loose.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\?/g, ".");
    if (new RegExp(`^${pattern}$`).test(name)) ignored = keep === "";
  }
  return ignored;
}

function checkGitignore(repo: string): boolean {
  const gi = read(join(repo, ".gitignore"));
  if (!gi) return false;
  // Whole line only: `.env.local` or `.env*.local` does not ignore `.env` itself.
  const ignoresEnv = /^\s*\.env\*?\s*$/m.test(gi);
  const keepsExample = /(^|\n)\s*!\.env\.example\b/.test(gi);
  return ignoresEnv && keepsExample && gitIgnores(gi, ".env", true) && !gitIgnores(gi, ".env.example", false);
}

// Foreign-product keys that betray a copied/stale .env.example (S-14 / P-02).
const STALE_MARKERS = /\b(Clerk|Ticketmaster|Stripe|Supabase|Twilio|WhatsApp|Discord)\b/i;

function checkEnvExample(repo: string): boolean {
  const ex = read(join(repo, ".env.example"));
  if (!ex) return false;
  // Schema-only = exists, has at least one VAR= line, carries no stale superset markers, and holds no real key (S-14).
  // A key filled in here is committed with the schema, and `hush scan` skips example files.
  const hasVars = /^[A-Z][A-Z0-9_]*=/m.test(ex);
  return hasVars && !STALE_MARKERS.test(ex) && scanText(ex, ".env.example", "working-tree").length === 0;
}

// A pre-commit or CI file counts only when it names a secret scanner, not a formatter alone.
const SCANNER_NAME =
  /gitleaks|trufflehog|detect-secrets|git-secrets|ggshield|talisman|ripsecrets|detect-private-key|hush scan/i;

function checkScanners(repo: string): boolean {
  return (
    existsSync(join(repo, ".gitleaks.toml")) ||
    SCANNER_NAME.test(read(join(repo, ".pre-commit-config.yaml")) ?? "") ||
    SCANNER_NAME.test(read(join(repo, ".github", "workflows", "acceptance.yml")) ?? "")
  );
}

/** sops encrypts a file for one rule only, the first whose path matches, so each rule is read on its own. */
function creationRules(body: string): string[] {
  const list = body.split(/^creation_rules:.*$/m)[1]?.split(/^[^\s-]/m)[0] ?? "";
  const indent = /^ *(?=-\s)/m.exec(list)?.[0] ?? "";
  const rules = list.split(new RegExp(`^${indent}-\\s`, "m")).slice(1);
  return rules.length > 0 ? rules : [body];
}

function checkSopsBreakglass(repo: string): boolean {
  const sops = read(join(repo, ".sops.yaml"));
  if (!sops) return false;
  // ≥2 DIFFERENT recipient keys (e.g. an age: alongside a kms:, or two age recipients).
  // The same key under two rules, or a key in a comment, is not a second recipient.
  const body = sops.replace(/(^|\s)#.*$/gm, "$1");
  // A key is often named once and reused: `&admin age1...` at the top, then `*admin` in each rule.
  const named = new Map([...body.matchAll(/&([\w-]+)[ \t]+(\S.*)/g)].map((m) => [m[1], m[2]]));
  const rules = creationRules(body.replace(/\*([\w-]+)/g, (_alias, name: string) => named.get(name) ?? ""));
  return rules.every((rule) => {
    const ageCount = new Set(rule.match(/age1[0-9a-z]+/g) ?? []).size;
    const hasKms = /kms:|gcp_kms:|azure_keyvault:/i.test(rule);
    return ageCount >= 2 || (ageCount >= 1 && hasKms);
  });
}

/** Run the full wiring report for `repoPath`. */
export function doctor(repoPath: string): DoctorReport {
  // Same guard as scan: a mistyped path must not read as a checked repo.
  if (!existsSync(repoPath) || !statSync(repoPath).isDirectory()) {
    throw new Error(`path not found or not a directory: ${repoPath} (nothing was checked)`);
  }
  const gitignore_ok = checkGitignore(repoPath);
  const env_example_schema_only = checkEnvExample(repoPath);
  const mcp = scanMcpConfig(repoPath);
  const mcp_refs_ok = mcp.refs_ok;
  const scanners_present = checkScanners(repoPath);
  const sops_breakglass = checkSopsBreakglass(repoPath);

  const checks = [
    gitignore_ok,
    env_example_schema_only,
    mcp_refs_ok,
    scanners_present,
    sops_breakglass,
  ];
  const score = Number(
    (checks.filter(Boolean).length / checks.length).toFixed(2),
  );

  const gaps: string[] = [];
  if (!gitignore_ok)
    gaps.push(".gitignore does not exclude .env* with !.env.example (O-01/P-01)");
  if (!env_example_schema_only)
    gaps.push(".env.example is missing, a stale superset, or holds a real key (rotate it first, O-04) — generate from real schema (S-14/P-02)");
  if (!mcp_refs_ok)
    gaps.push(".mcp.json contains a literal secret (use ${VAR} refs) (P-16)");
  if (!scanners_present)
    gaps.push("no scanner config (.gitleaks.toml / pre-commit / CI) — run `hush init --scanner` (O-03)");
  if (!sops_breakglass)
    gaps.push(".sops.yaml lacks a break-glass 2nd recipient (O-07/S-04) — if you use SOPS");

  return {
    gitignore_ok,
    env_example_schema_only,
    mcp_refs_ok,
    scanners_present,
    sops_breakglass,
    score,
    gaps,
    recommended_pin: `gitleaks ${GITLEAKS_PINNED_VERSION}`,
  };
}
