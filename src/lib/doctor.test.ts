import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctor } from "./doctor.js";

describe("doctor on .gitignore and .env.example (O-01/P-01)", () => {
  let repo: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "hush-doctor-"));
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  const gitignoreOk = (body: string): boolean => {
    writeFileSync(join(repo, ".gitignore"), body, "utf8");
    return doctor(repo).gitignore_ok;
  };

  it("is false when only the .local variants are ignored", () => {
    expect(gitignoreOk(".env*.local\n!.env.example\n")).toBe(false);
    expect(gitignoreOk(".env.local\n!.env.example\n")).toBe(false);
  });

  it("is true when .env itself is ignored and the example is kept", () => {
    expect(gitignoreOk("node_modules\n.env*\n!.env.example\n")).toBe(true);
    expect(gitignoreOk(".env\r\n.env.local\r\n!.env.example\r\n")).toBe(true);
    expect(gitignoreOk("\u{feff}.env*\n!.env.example\n")).toBe(true); // git skips a byte order mark
    expect(gitignoreOk(`.env*\n!.env.example\n*.py[cod]\n${"x".repeat(200_000)}\n`)).toBe(true); // lines about other files
  });

  it("is false when git itself would take .env, or leave the example out", () => {
    expect(gitignoreOk("  .env*\n  !.env.example\n")).toBe(false); // an indented line is about another name
    expect(gitignoreOk(".env*\n!.env.example\n!.env\n")).toBe(false); // a later line brings .env back
    expect(gitignoreOk("!.env.example\n.env*\n")).toBe(false); // the last line that matches wins
    for (const line of ["!/**/.env", "![.]env", "\\.env.*"]) expect(gitignoreOk(`.env*\n!.env.example\n${line}\n`)).toBe(false);
  });

  it("env_example_schema_only is false for a real key and true for a placeholder (S-14)", () => {
    const schemaOnly = (value: string): boolean => {
      writeFileSync(join(repo, ".env.example"), `ANTHROPIC_API_KEY=${value}\n`, "utf8");
      return doctor(repo).env_example_schema_only;
    };
    expect(schemaOnly(["sk", "ant", "Zq9".repeat(8)].join("-"))).toBe(false);
    expect(schemaOnly(["sk", "ant", "your-api-key-here"].join("-"))).toBe(true);
  });
});
