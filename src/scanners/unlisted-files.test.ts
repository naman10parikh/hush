/** A repository whose files git cannot list was not scanned, so it must not be marked as scanned. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The built-in scanner alone, whether or not gitleaks is installed here.
vi.mock("./gitleaks.js", () => ({ gitleaksScan: () => ({ available: false, findings: [] }) }));

import { scanRepo } from "./index.js";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hush-unlisted-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}

it("does not call a repository with a damaged index scanned", () => {
  git("init", "-q");
  writeFileSync(join(dir, "a.txt"), "ok\n");
  git("add", ".");
  expect(scanRepo({ path: dir }).scanners.builtin).toBe(true);

  writeFileSync(join(dir, ".git", "index"), "not an index");
  const report = scanRepo({ path: dir });
  expect(report.scanners.builtin).toBe(false);
  expect(report.notes.join(" ")).toContain("does NOT mean clean");
});

it("does not call a bare repository scanned", () => {
  git("init", "-q", "--bare");
  const report = scanRepo({ path: dir });
  expect(report.scanners.builtin).toBe(false);
  expect(report.notes.join(" ")).toContain("does NOT mean clean");
});

it("still reports a failed history scan when the files cannot be listed", () => {
  git("init", "-q");
  git("config", "user.email", "t@hush.local");
  git("config", "user.name", "hush");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(dir, "README.md"), "ok\n");
  writeFileSync(join(dir, "gone.txt"), "removed later\n");
  git("add", ".");
  git("commit", "-qm", "one");
  const blob = git("rev-parse", "HEAD:gone.txt");
  git("rm", "-q", "gone.txt");
  git("commit", "-qm", "two");

  rmSync(join(dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)), { force: true });
  writeFileSync(join(dir, ".git", "index"), "not an index");
  expect(scanRepo({ path: dir, history: true }).exitCode).toBe(2);
});
