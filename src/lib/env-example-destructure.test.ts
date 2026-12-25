import { describe, it, expect, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverEnvVars } from "./env-example.js";

let dir = "";
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("discoverEnvVars reads destructured env vars (S-14)", () => {
  it("finds plain, renamed and defaulted names, and nothing else", () => {
    dir = mkdtempSync(join(tmpdir(), "hush-envex-destructure-"));
    writeFileSync(
      join(dir, "config.ts"),
      [
        'const { DATABASE_URL, REDIS_URL: redis = "x", NODE_ENV } = process.env;',
        "const {",
        "  VITE_API_BASE,",
        "} = import.meta.env;",
        "const { NOT_ENV } = settings;",
        "const { INNER_FIELD } = process.env.SOME_JSON;",
        "",
      ].join("\n"),
      "utf8",
    );
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "-A"], { cwd: dir });
    expect(discoverEnvVars(dir)).toEqual(["DATABASE_URL", "REDIS_URL", "SOME_JSON", "VITE_API_BASE"]);
  });
});
