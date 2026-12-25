import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateEnvExample } from "./env-example.js";
import { scaffold } from "./scaffold.js";

describe("a folder git cannot list is not a repo with no env vars (S-14)", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hush-envex-nogit-"));
    writeFileSync(join(dir, "app.ts"), "export const url = process.env.DATABASE_URL;\n", "utf8");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("fails instead of reporting an empty schema", () => {
    expect(() => generateEnvExample(dir)).toThrow(/git could not list/);
  });

  it("init writes no empty .env.example, so a later run can write the real one", () => {
    const [first] = scaffold(dir, { envExample: true });
    expect(first?.status).toBe("skipped-unavailable");
    expect(existsSync(join(dir, ".env.example"))).toBe(false);

    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "-A"], { cwd: dir });
    const [second] = scaffold(dir, { envExample: true });
    expect(second?.status).toBe("written");
    expect(readFileSync(join(dir, ".env.example"), "utf8")).toContain("DATABASE_URL=");
  });
});
