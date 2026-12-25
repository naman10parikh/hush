/** `hush scan --staged` must read the staged copy, which is what the next commit takes, not only the file on disk. */
import { afterEach, beforeEach, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { scanRepo } from "./index.js";

const realPath = process.env.PATH;
let dir = "";
let repo = "";

const git = (args: string[], input?: string): string =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", input });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hush-staged-"));
  repo = join(dir, "repo");
  const bin = join(dir, "bin");
  mkdirSync(repo);
  mkdirSync(bin);
  // A stand-in gitleaks that finds nothing, so only the built-in scanner is under test.
  writeFileSync(join(bin, "gitleaks"), "#!/bin/sh\necho '[]'\n", { mode: 0o755 });
  process.env.PATH = `${bin}${delimiter}${realPath}`;
  git(["init", "-q"]);
});

afterEach(() => {
  process.env.PATH = realPath;
  rmSync(dir, { recursive: true, force: true });
});

it("finds a key that is staged but already edited out of the file on disk", () => {
  // Built at run time so no secret-shaped literal sits in the source.
  const fakeKey = ["sk", "ant", "Zq9".repeat(8)].join("-");
  writeFileSync(join(repo, "app.ts"), `const key = "${fakeKey}";\n`);
  git(["add", "app.ts"]);
  writeFileSync(join(repo, "app.ts"), "const key = process.env.KEY;\n");

  const report = scanRepo({ path: repo, staged: true });
  expect(report.exitCode).toBe(1);
  expect(report.findings).toMatchObject([{ rule: "anthropic-api-key", file: "app.ts" }]);
  expect(JSON.stringify(report.findings)).not.toContain(fakeKey);
});

it("does not stop on a file that is in a merge conflict", () => {
  writeFileSync(join(repo, "c.ts"), "const a = 1;\n");
  git(["add", "c.ts"]);
  git([
    "-c", "user.email=t@hush.test", "-c", "user.name=hush", "-c", "commit.gpgsign=false",
    "commit", "-qm", "x",
  ]);
  const sha = git(["rev-parse", "HEAD:c.ts"]).trim();
  // Replace the plain index entry with the three conflict stages.
  const stages = [1, 2, 3].map((n) => `100644 ${sha} ${n}\tc.ts\n`).join("");
  git(["update-index", "--index-info"], `0 ${"0".repeat(40)}\tc.ts\n${stages}`);

  expect(scanRepo({ path: repo, staged: true }).exitCode).toBe(0);
});
