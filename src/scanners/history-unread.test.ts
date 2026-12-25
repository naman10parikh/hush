/** A history scan that was asked for and failed must not read as a clean history. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

// The built-in scanner alone, whether or not gitleaks is installed here.
vi.mock("./gitleaks.js", () => ({ gitleaksScan: () => ({ available: false, findings: [] }) }));

import { scanRepo } from "./index.js";

let dir = "";
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}

it("reports a failed history scan instead of an all-clear", () => {
  dir = mkdtempSync(join(tmpdir(), "hush-history-"));
  git("init", "-q");
  git("config", "user.email", "t@hush.local");
  git("config", "user.name", "hush");
  writeFileSync(join(dir, "README.md"), "ok\n");
  writeFileSync(join(dir, "gone.txt"), "removed later\n");
  git("add", ".");
  git("commit", "-qm", "one");
  const blob = git("rev-parse", "HEAD:gone.txt");
  git("rm", "-q", "gone.txt");
  git("commit", "-qm", "two");
  expect(scanRepo({ path: dir, history: true }).exitCode).toBe(0);

  // git log -p now stops with an error, as it does when the output is over the buffer.
  rmSync(join(dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)), { force: true });
  const report = scanRepo({ path: dir, history: true });
  expect(report.exitCode).toBe(2);
  expect(report.notes.join(" ")).toContain("history could not be read");
});
