import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverEnvVars } from "./env-example.js";

describe("discoverEnvVars reads Python (S-14)", () => {
  let repo: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "hush-envex-"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("finds the subscript, default and getenv forms", () => {
    writeFileSync(
      join(repo, "app.py"),
      [
        "import os",
        'a = os.environ["DATABASE_URL"]',
        'b = os.environ.get("REDIS_URL", "x")',
        "c = os.getenv('API_TOKEN')",
        'd = os.environ.get("PLAIN_GET")',
        "",
      ].join("\n"),
      "utf8",
    );
    execFileSync("git", ["add", "-A"], { cwd: repo });
    expect(discoverEnvVars(repo)).toEqual(["API_TOKEN", "DATABASE_URL", "PLAIN_GET", "REDIS_URL"]);
  });
});
