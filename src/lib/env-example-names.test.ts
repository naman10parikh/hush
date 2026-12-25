import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverEnvVars } from "./env-example.js";

describe("discoverEnvVars reads files with non-ASCII names (S-14)", () => {
  let repo: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "hush-envex-names-"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("finds the vars in both files", () => {
    writeFileSync(join(repo, "a.ts"), "export const a = process.env.API_TOKEN;\n", "utf8");
    writeFileSync(join(repo, "caf\u00e9.ts"), "export const b = process.env.DATABASE_URL;\n", "utf8");
    execFileSync("git", ["add", "-A"], { cwd: repo });
    expect(discoverEnvVars(repo)).toEqual(["API_TOKEN", "DATABASE_URL"]);
  });
});
