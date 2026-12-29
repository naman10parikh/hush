import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The built-in scanner alone, whether or not gitleaks is installed here.
vi.mock("./gitleaks.js", () => ({ gitleaksScan: () => ({ available: false, findings: [] }) }));

import { builtinScan } from "./builtin.js";
import { scanRepo } from "./index.js";

// A git hook exports GIT_DIR and friends. Left set, the throwaway repositories below would be the caller's real one.
for (const name of Object.keys(process.env)) if (name.startsWith("GIT_")) delete process.env[name];

function gitRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "hush-scan-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "t@hush.local"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "hush"], { cwd: dir });
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), body);
  }
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["commit", "-qm", "x"], { cwd: dir });
  return dir;
}

describe("builtinScan (GT-3: no-FN AND no-FP)", () => {
  let plantedDir: string;
  let cleanDir: string;

  beforeAll(() => {
    plantedDir = gitRepo({
      "leaked.env": "ANTHROPIC_API_KEY=sk-ant-DUMMYDUMMYDUMMYDUMMYDUMMYDUMMY00\n",
    });
    cleanDir = gitRepo({
      "README.md": "# project\nok\n",
      "test.txt": 'password = "password"\nconst sha = "a".repeat(40)\n',
    });
  });

  afterAll(() => {
    rmSync(plantedDir, { recursive: true, force: true });
    rmSync(cleanDir, { recursive: true, force: true });
  });

  it("finds the planted key (no false-negative)", () => {
    const r = builtinScan(plantedDir, { history: true });
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.findings.some((f) => f.rule === "anthropic-api-key")).toBe(true);
  });

  it("redacts the secret in the finding (O-09)", () => {
    const r = builtinScan(plantedDir, { history: true });
    const blob = JSON.stringify(r.findings);
    expect(blob).not.toMatch(/sk-ant-[A-Za-z]/);
  });

  it("does NOT flag a clean repo (no false-positive storm, S-12)", () => {
    const r = builtinScan(cleanDir, { history: true });
    expect(r.findings.length).toBe(0);
  });
});

describe("a scan that did not read a file does not call the repository clean", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.skipIf(process.getuid?.() === 0)("names a file without read permission and exits 2", () => {
    dir = gitRepo({ "a.txt": "one\n", "locked.txt": "two\n", "gone.txt": "three\n" });
    chmodSync(join(dir, "locked.txt"), 0);
    rmSync(join(dir, "gone.txt")); // deleted on disk: nothing to read, so nothing to report
    const report = scanRepo({ path: dir });
    expect(report.exitCode).toBe(2);
    expect(report.notes.join(" ")).toContain("NOT an all-clear): locked.txt");
    expect(report.notes.join(" ")).not.toContain("gone.txt");
  });

  it("names a file over the size limit, in the folder and in the index", () => {
    dir = gitRepo({ "a.txt": "one\n" });
    truncateSync(join(dir, "a.txt"), 50_000_001);
    expect(builtinScan(dir).unread).toEqual(["a.txt"]);
  });

  it("reads a long log that holds a zero byte, and names a large binary file it did not read", () => {
    const key = ["sk", "ant", "Zq9".repeat(8)].join("-");
    const long = "an ordinary line of a log\n".repeat(50_000);
    dir = gitRepo({ "app.log": `cut\0\n${long}${key}\n`, "app.db": `SQLite format 3\0\x10\0\x01${long}${key}\n` });
    const report = scanRepo({ path: dir });
    expect(report.findings.map((f) => f.file)).toEqual(["app.log"]);
    expect(report.notes.join(" ")).toContain("app.db");
  });

  it("does not quote a very long line, and stays quick on one with many keys", () => {
    const keys = Array.from({ length: 300 }, (_, i) => ["sk", "ant", `Zq9${i}`.repeat(6)].join("-"));
    dir = gitRepo({ "dump.json": keys.map((key) => `"${key}","${"plain text ".repeat(900)}"`).join(",") });
    const started = performance.now();
    const { findings } = builtinScan(dir);
    expect(performance.now() - started).toBeLessThan(5000);
    expect(findings.map((f) => f.redacted_snippet)).toEqual(["[REDACTED:anthropic-api-key] in a very long line"]);
  });
});

describe("builtinScan --history reads every commit (S-02)", () => {
  // Fake, built from parts so no key-shaped literal sits in the source.
  const KEY = `KEY=${["sk", "ant", "Zq9".repeat(8)].join("-")}\n`;
  let dir = "";
  const git = (...args: string[]): void => void execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  const rules = (): string[] => builtinScan(dir, { history: true }).findings.map((f) => `${f.source} ${f.rule}`);
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("finds a key typed while finishing a merge and removed later, also when another commit cannot be read", () => {
    dir = gitRepo({ "a.txt": "one\n", "b.txt": "two\n" });
    git("checkout", "-qb", "side");
    git("commit", "-qm", "side", "--allow-empty");
    git("checkout", "-q", "-");
    git("commit", "-qm", "main", "--allow-empty");
    git("merge", "-q", "--no-commit", "side");
    writeFileSync(join(dir, "a.txt"), KEY);
    git("commit", "-qam", "merge");
    writeFileSync(join(dir, "a.txt"), "one\n");
    git("commit", "-qam", "removed");
    expect(rules()).toEqual(["history anthropic-api-key"]);
    // Without this file the first commit cannot be printed, as when a history is over the buffer.
    const blob = execFileSync("git", ["hash-object", "b.txt"], { cwd: dir, encoding: "utf8" }).trim();
    rmSync(join(dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
    expect(rules()).toEqual(["history anthropic-api-key"]);
  });

  it("finds a key in a stash, the newest or an older one", () => {
    dir = gitRepo({ "a.txt": "one\n" });
    writeFileSync(join(dir, "a.txt"), KEY);
    git("stash");
    expect(rules()).toEqual(["history anthropic-api-key"]);
    writeFileSync(join(dir, "a.txt"), "two\n");
    git("stash");
    expect(rules()).toEqual(["history anthropic-api-key"]);
  });

  it("finds a key in a UTF-16 file that a later commit removed, though git calls that file binary", () => {
    dir = gitRepo({ "a.txt": "one\n" });
    writeFileSync(join(dir, "key.txt"), Buffer.from(`\u{feff}${KEY}`, "utf16le"));
    git("add", ".");
    git("commit", "-qm", "added");
    git("rm", "-q", "key.txt");
    git("commit", "-qm", "removed");
    expect(rules()).toEqual(["history anthropic-api-key"]);
  });

  it("finds a key on a line that starts with ++, also when git is set to hide the first commit", () => {
    dir = gitRepo({ "a.patch": `++${KEY}` });
    git("config", "log.showRoot", "false");
    expect(rules()).toContain("history anthropic-api-key");
  });
});
