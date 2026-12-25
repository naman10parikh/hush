/** The acceptance script must never write to the repository a git hook was started from. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "run-acceptance.sh");
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));

it("leaves the caller's repository alone when GIT_DIR is set", () => {
  const caller = mkdtempSync(join(tmpdir(), "hush-caller-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: caller, env: cleanEnv, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.email", "caller@hush.test");
    git("config", "user.name", "caller");
    git("config", "commit.gpgsign", "false");
    git("commit", "-q", "--allow-empty", "-m", "mine");
    const before = git("rev-parse", "HEAD");

    // An empty stand-in for the CLI: the script plants its repo, then stops at block 1.
    // So this needs no dist/ and adds no line to the tracked logs/runs.jsonl.
    const stub = join(caller, "stub.js");
    writeFileSync(stub, "");
    const run = spawnSync("bash", [SCRIPT], {
      encoding: "utf8",
      env: { ...cleanEnv, GIT_DIR: join(caller, ".git"), HUSH_BIN: stub, ACCEPT_K: "1" },
    });

    expect(run.stderr).toContain("block1"); // it got past the plant
    expect(git("rev-parse", "HEAD")).toBe(before);
    expect(git("config", "user.email")).toBe("caller@hush.test");
  } finally {
    rmSync(caller, { recursive: true, force: true });
  }
}, 60_000);

it("refuses an ACCEPT_K that would run no block", () => {
  for (const k of ["three", "0"]) {
    // Any existing file will do as the CLI: no block may start.
    const run = spawnSync("bash", [SCRIPT], {
      encoding: "utf8",
      env: { ...cleanEnv, HUSH_BIN: SCRIPT, ACCEPT_K: k },
    });
    expect(run.stdout).not.toContain("ACCEPTANCE PASS");
    expect(run.stderr).toContain("ACCEPT_K");
    expect(run.status).toBe(1);
  }
}, 30_000);
