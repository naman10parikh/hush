import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctor } from "./doctor.js";

describe("doctor gitignore_ok (O-01/P-01)", () => {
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
  });
});
