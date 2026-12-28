import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { builtinScan } from "./builtin.js";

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

  it("finds a key on a line that starts with ++, also when git is set to hide the first commit", () => {
    dir = gitRepo({ "a.patch": `++${KEY}` });
    git("config", "log.showRoot", "false");
    expect(rules()).toContain("history anthropic-api-key");
  });
});
