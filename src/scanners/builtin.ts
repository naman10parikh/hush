/**
 * builtin.ts — hush's offline, zero-dependency secret scanner.
 *
 * Why it exists: the acceptance test MUST be $0 and offline-capable (PLAN
 * Assumption 3). gitleaks/trufflehog are the preferred wired tools (O-03) but
 * may be absent (verified: neither is installed in this environment). This
 * built-in scanner guarantees the core finding (a planted `sk-ant-`/`AKIA`/
 * `ghp_` key) is caught with NO binary, NO network — making the scanner stack
 * LAYERED (builtin + gitleaks + trufflehog), which is O-03's spirit, and the
 * acceptance bar starvation-proof.
 *
 * No-FP design (GT-3 / S-12): repo scanning uses only the high-signal PREFIX
 * patterns (not entropy — a 40-char git SHA is high-entropy but not a secret),
 * and skips schema/example files (placeholders are not leaks, O-02).
 */
import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { SECRET_PATTERNS, redact } from "../lib/redact.js";

export interface Finding {
  readonly rule: string;
  readonly file: string;
  /** Always redacted — never the raw value (O-09). */
  readonly redacted_snippet: string;
  readonly source: "working-tree" | "working-tree-untracked" | "history";
}

/**
 * Files that are schemas/examples/tests — placeholders + dummy fixtures, never
 * real leaks (allowlist). This is the S-12/P-03 baseline: test files routinely
 * carry secret-SHAPED dummy values (`sk-ant-DUMMY…`), and flagging them is the
 * #1302 false-positive storm. EXTEND, don't disable — real secrets in real code
 * still fire. Mirrors the `.gitleaks.toml` allowlist that `hush init` generates.
 */
const ALLOWLIST_FILE =
  /(\.example|\.sample|\.template|\.schema|\.defaults)$|(^|\/)(fixtures?|testdata)\/|\.(test|spec)\.[cm]?[jt]sx?$/i;
/** A binary file over the first size is skipped, and a text file over the second is not read. The scan names both. */
const MAX_BINARY_BYTES = 1_000_000;
const MAX_FILE_BYTES = 50_000_000;
/** A longer line is not quoted in a finding: masking it again for each match would take minutes. */
const MAX_QUOTED_LINE = 10_000;

function gitBytes(args: readonly string[], cwd: string, input?: string): Buffer {
  return execFileSync("git", args, { cwd, maxBuffer: 64 * 1024 * 1024, input });
}

function git(args: readonly string[], cwd: string): string {
  return gitBytes(args, cwd).toString("utf8");
}

/**
 * True when the start of a file is not text. Zero bytes alone do not make it binary: UTF-16 without a byte order mark holds
 * them, and so does a log that was cut short while a program still wrote to it.
 */
function isBinary(head: Buffer): boolean {
  return head.includes(0) && head.some((b) => b > 0 && b < 32 && (b < 7 || b > 13) && b !== 27);
}

/** The first bytes of a file that is too large to read whole. */
function headOf(path: string): Buffer {
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(8000);
    return head.subarray(0, readSync(fd, head, 0, head.length, 0));
  } finally {
    closeSync(fd);
  }
}

/**
 * The text of a file, or null for a large binary one. Windows PowerShell writes UTF-16, which is ASCII with a zero byte
 * beside each letter. Without the zero bytes the key patterns match it, with or without a byte order mark.
 */
function fileText(bytes: Buffer): string | null {
  const mark = bytes.length > 1 ? bytes.readUInt16BE(0) : 0;
  const isUtf16 = mark === 0xfffe || mark === 0xfeff;
  if (bytes.length > MAX_BINARY_BYTES && !isUtf16 && isBinary(bytes.subarray(0, 8000))) return null;
  return bytes.toString("utf8").replace(/\0/g, "");
}

function isGitRepo(cwd: string): boolean {
  try {
    // stdio: pipe (not inherit) so git's "fatal: not a git repository" stderr is
    // captured here, never bled to the user's terminal — a non-git path is an
    // expected, handled case, not an error the user should see raw.
    execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Obvious dummy/placeholder markers (S-12/P-03; mirrors the dummy allowlist
 * `hush init` writes into .gitleaks.toml). A `sk-ant-DUMMY…` in source/docs is a
 * placeholder, not a leak. Applied to WORKING-TREE matches only — a secret in
 * git HISTORY is the leaked-then-removed case (S-02) and is always reported,
 * which is why the acceptance test plants its key with `--history`.
 */
const DUMMY_VALUE = /DUMMY|EXAMPLE|PLACEHOLDER|CHANGEME|REPLACE|REDACTED|XXXXXXXX|YOUR(?:[_-]|KEY)|FAKE|\bSAMPLE\b/i;

/** Scan one blob of text; return findings tagging each match with its rule. */
export function scanText(
  text: string,
  file: string,
  source: Finding["source"],
): Finding[] {
  const found: Finding[] = [];
  const seen = new Set<string>();
  for (const { rule, regex } of SECRET_PATTERNS) {
    // Use a LOCAL clone for the exec loop: redact() below mutates the shared
    // SECRET_PATTERNS regex objects' lastIndex, which would reset this loop to
    // position 0 and spin forever (shared-global-regex aliasing). The clone is
    // independent of redact()'s side effects.
    const local = new RegExp(regex.source, regex.flags);
    let m: RegExpExecArray | null;
    while ((m = local.exec(text)) !== null) {
      const matched = m[0];
      // Skip obvious placeholders in the working tree (not in history). Applies to
      // both tracked and untracked working-tree files — a `sk-ant-DUMMY…` sitting
      // uncommitted is still a placeholder, not a leak.
      if (source !== "history" && DUMMY_VALUE.test(matched)) {
        if (m.index === local.lastIndex) local.lastIndex++;
        continue;
      }
      // Redact the surrounding line so the snippet is safe to print (O-09).
      const lineStart = text.lastIndexOf("\n", m.index) + 1;
      const lineEnd = text.indexOf("\n", m.index);
      const line = text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
      const masked = line.length > MAX_QUOTED_LINE ? `[REDACTED:${rule}] in a very long line` : redact(line);
      const key = `${rule}:${file}:${masked}`;
      if (!seen.has(key)) {
        seen.add(key);
        found.push({
          rule,
          file,
          redacted_snippet: masked.trim().slice(0, 200),
          source,
        });
      }
      // Guard against any zero-width match (defensive; current patterns are ≥1 char).
      if (m.index === local.lastIndex) local.lastIndex++;
    }
  }
  return found;
}

/**
 * List git-tracked files in the working tree (respects .gitignore by construction).
 * Null when git cannot list them (a damaged index): that is not an empty repository.
 */
function trackedFiles(cwd: string): string[] | null {
  try {
    // -z: without it git quotes a non-ASCII name, and the quoted path does not open.
    return git(["ls-files", "-z"], cwd)
      .split("\0")
      .filter(Boolean);
  } catch {
    return null;
  }
}

/**
 * List untracked-but-NOT-gitignored files (`git ls-files --others
 * --exclude-standard`). These are files the developer has staged for a future
 * commit — the exact place a pre-commit safety scan must look. Scanning them is
 * NOT scope creep: `--exclude-standard` still honours .gitignore, so a gitignored
 * `.env` and node_modules stay skipped, preserving the tracked-scan intent above.
 * Fixes the false-green where a git repo with an uncommitted secret file reported
 * "clean" (the same false-all-clear class the path guard in index.ts forbids).
 * Null when git cannot list them (a damaged index, or a bare repository, which has no working tree).
 */
function untrackedNonIgnoredFiles(cwd: string): string[] | null {
  try {
    return git(["ls-files", "-z", "--others", "--exclude-standard"], cwd)
      .split("\0")
      .filter(Boolean);
  } catch {
    return null;
  }
}

/**
 * Git calls UTF-16 text binary, and `git log -p` prints none of a binary file. So each version of such a file in the
 * history is read by itself and given to `scan`, up to the size at which the folder scan skips a binary file. Returns how
 * many versions were larger.
 */
function scanBinaryVersions(cwd: string, stashes: readonly string[], scan: (text: string) => void): number {
  const log = ["-c", "log.showRoot=true", "log", "-m", "--all", "--no-renames", "--format=", "--raw", "--no-abbrev"];
  const parts = git([...log, "--numstat", "-z", ...stashes], cwd).split("\0");
  const blobs = new Map<string, string>(); // each path's blob in the commit whose numstat lines come next
  const ids = new Set<string>();
  parts.forEach((part, i) => {
    const blob = /^\n?:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) /.exec(part)?.[1];
    if (blob !== undefined) blobs.set(parts[i + 1] ?? "", blob);
    const id = blobs.get(/^\n?-\t-\t([^]+)$/.exec(part)?.[1] ?? "");
    if (id !== undefined && !/^0+$/.test(id)) ids.add(id); // all zeros: the commit deleted the file
  });
  if (ids.size === 0) return 0;
  const sizes = gitBytes(["cat-file", "--batch-check=%(objectname) %(objectsize)"], cwd, [...ids].join("\n"));
  const small = sizes.toString("latin1").split("\n").filter((l) => l && Number(l.split(" ")[1]) <= MAX_BINARY_BYTES);
  const large = ids.size - small.length;
  // 40 files of at most 1 MB at a time, so git's answer fits the buffer.
  while (small.length > 0) {
    const out = gitBytes(["cat-file", "--batch"], cwd, small.splice(0, 40).map((l) => l.split(" ")[0]).join("\n"));
    for (let at = 0; at < out.length; ) {
      const start = out.indexOf(10, at) + 1;
      const end = start + Number(out.toString("latin1", at, start).split(" ")[2]);
      scan(fileText(out.subarray(start, end)) ?? "");
      at = end + 1;
    }
  }
  return large;
}

export interface BuiltinScanResult {
  readonly findings: readonly Finding[];
  readonly is_git_repo: boolean;
  /** False when the path is not a repository, or git could not list its files. */
  readonly scanned_working_tree: boolean;
  readonly scanned_history: boolean;
  /** Count of untracked-but-not-gitignored files that were scanned (about-to-commit surface). */
  readonly scanned_untracked_count: number;
  /** Files that are there but were not read: no permission, or over the size limit. */
  readonly unread: readonly string[];
  /** Binary files over 1 MB, which are never read. */
  readonly skipped: readonly string[];
}

/**
 * Run the built-in scanner over `path`. Always scans the working tree; scans
 * git history (`git log -p`) when `history` is true (the realistic
 * leaked-then-removed case).
 */
export function builtinScan(
  path: string,
  opts: { readonly history?: boolean; readonly staged?: boolean } = {},
): BuiltinScanResult {
  const cwd = path;
  const findings: Finding[] = [];

  // 1) Working tree — tracked files (skips node_modules, .env via .gitignore) PLUS
  // untracked-but-not-gitignored files (the about-to-commit surface). Both honour
  // .gitignore; scanning the untracked set closes the false-green where a fresh
  // repo's uncommitted secret file reported "clean".
  const repo = isGitRepo(cwd);
  const files = repo ? trackedFiles(cwd) : null;
  const untracked = repo ? untrackedNonIgnoredFiles(cwd) : null;
  let scannedUntracked = 0;
  const unread: string[] = [];
  const skipped: string[] = [];
  const scanFile = (rel: string, source: Finding["source"]): void => {
    if (ALLOWLIST_FILE.test(rel)) return;
    const full = join(cwd, rel);
    try {
      const st = statSync(full);
      if (!st.isFile()) return; // a submodule, or a link to a folder
      if (st.size > MAX_FILE_BYTES) {
        (isBinary(headOf(full)) ? skipped : unread).push(rel);
        return;
      }
      const text = fileText(readFileSync(full));
      if (text === null) {
        skipped.push(rel);
        return;
      }
      findings.push(...scanText(text, rel, source));
      if (source === "working-tree-untracked") scannedUntracked++;
    } catch (err) {
      // A tracked file that was deleted, or a link to nothing, holds no key. Anything else was not scanned.
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") unread.push(rel);
    }
  };
  for (const rel of files ?? []) scanFile(rel, "working-tree");
  for (const rel of untracked ?? []) scanFile(rel, "working-tree-untracked");

  // 1b) The index — a commit takes the staged copy, which can still hold a secret that
  // was since edited out of the file on disk. Deleted and unmerged paths have no staged copy.
  if (opts.staged && repo) {
    const staged = git(
      ["diff", "--cached", "--name-only", "-z", "--relative", "--diff-filter=du", "--ignore-submodules"],
      cwd,
    )
      .split("\0")
      .filter(Boolean);
    for (const rel of staged) {
      if (ALLOWLIST_FILE.test(rel)) continue;
      const blob = `:./${rel}`;
      if (Number(git(["cat-file", "-s", blob], cwd)) > MAX_FILE_BYTES) {
        if (!skipped.includes(rel)) unread.push(rel);
        continue;
      }
      const text = fileText(gitBytes(["cat-file", "blob", blob], cwd));
      if (text !== null) findings.push(...scanText(text, rel, "working-tree"));
    }
  }

  // 2) History — patch content of all commits (catches leaked-then-removed secrets).
  let scannedHistory = false;
  if (opts.history && repo) {
    try {
      // --all reaches only the newest stash, so each one is named. The [h] makes it a pattern: no stash is no error.
      const stashes = git(["rev-list", "-g", "--glob=refs/stas[h]"], cwd).split("\n").filter(Boolean);
      // A key can be in a commit message too.
      const messages = git(["log", "--format=%B", "--all", "--no-color", ...stashes], cwd);
      findings.push(...scanText(messages, "<git-commit-messages>", "history"));
      // git log -p alone prints nothing for a merge or a stash, so --cc adds the lines they brought in themselves.
      // They go first: gitleaks never reads them, so they must count even when the rest is over the buffer.
      for (const part of ["--merges", "--no-merges"]) {
        // A user's own git config can hide the first commit.
        const log = ["-c", "log.showRoot=true", "log", "-p", "--cc", part, "--all", "--no-color", ...stashes];
        // Only scan added lines ('+') to avoid double-counting and metadata noise. `+++` names a file only above the
        // first @@. Below it, it is an added line that itself starts with `++`.
        let inHunk = false;
        const added = git(log, cwd)
          .split("\n")
          .filter((l) => {
            if (l.startsWith("diff --")) inHunk = false;
            else if (l.startsWith("@@")) inHunk = true;
            return inHunk && l.startsWith("+");
          })
          .map((l) => l.slice(1))
          .join("\n");
        findings.push(...scanText(added, "<git-history>", "history"));
      }
      const large = scanBinaryVersions(cwd, stashes, (text) => {
        findings.push(...scanText(text, "<git-history>", "history"));
      });
      if (large > 0) skipped.push(`${large} version(s) in the history`);
      scannedHistory = true;
    } catch {
      // Intentionally silent: history scan best-effort (shallow clone / no commits).
    }
  }

  // Dedup across sources (same rule+file+snippet).
  const uniq = new Map<string, Finding>();
  for (const f of findings) {
    uniq.set(`${f.rule}:${f.file}:${f.redacted_snippet}`, f);
  }

  return {
    findings: [...uniq.values()],
    is_git_repo: repo,
    scanned_working_tree: files !== null && untracked !== null,
    scanned_history: scannedHistory,
    scanned_untracked_count: scannedUntracked,
    unread: [...new Set(unread)],
    skipped: [...new Set(skipped)],
  };
}
