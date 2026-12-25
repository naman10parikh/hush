/** The acceptance script must stop when it cannot build its throwaway repositories. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "run-acceptance.sh");
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));

// Stands in for the CLI and gives every block the answer it wants, so only the setup can fail.
const STUB = `
const args = process.argv.slice(2);
if (args[0] === "doctor") process.stdout.write('{"gitignore_ok":false,"score":1}');
else if (args.includes("--json")) {
  process.stdout.write('{"rule":"stub"}');
  process.exitCode = 1;
}
`;

let root = "";
let stub = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hush-setup-"));
  stub = join(root, "stub.cjs");
  writeFileSync(stub, STUB);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it("leaves the caller's repository alone when mktemp fails", () => {
  const caller = join(root, "caller");
  const bin = join(root, "bin");
  mkdirSync(caller);
  mkdirSync(bin);
  writeFileSync(join(bin, "mktemp"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: caller, env: cleanEnv, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.email", "caller@hush.test");
  git("config", "user.name", "caller");
  git("config", "commit.gpgsign", "false");
  git("commit", "-q", "--allow-empty", "-m", "mine");
  writeFileSync(join(caller, "work.txt"), "in progress");
  git("add", "work.txt");
  const before = git("rev-parse", "HEAD");

  const run = spawnSync("bash", [SCRIPT], {
    cwd: caller,
    encoding: "utf8",
    env: { ...cleanEnv, PATH: `${bin}${delimiter}${process.env.PATH}`, HUSH_BIN: stub, ACCEPT_K: "1" },
  });

  expect(run.status).not.toBe(0);
  expect(git("rev-parse", "HEAD")).toBe(before);
  expect(git("config", "user.email")).toBe("caller@hush.test");
}, 60_000);

it("does not pass when git refuses the commit", () => {
  const hooks = join(root, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(root, ".gitconfig"), `[core]\n\thooksPath = ${hooks}\n`);

  const run = spawnSync("bash", [SCRIPT], {
    cwd: root,
    encoding: "utf8",
    env: { ...cleanEnv, HOME: root, HUSH_BIN: stub, ACCEPT_K: "1" },
  });

  expect(run.stdout).not.toContain("ACCEPTANCE PASS");
  expect(run.status).not.toBe(0);
}, 60_000);
