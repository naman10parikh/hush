import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctor } from "./doctor.js";

describe("doctor path guard", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hush-doctor-path-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses a missing path and a plain file instead of scoring them", () => {
    writeFileSync(join(dir, "file.txt"), "x", "utf8");
    expect(() => doctor(join(dir, "nope"))).toThrow(/path not found/);
    expect(() => doctor(join(dir, "file.txt"))).toThrow(/path not found/);
  });

  it("still reports on a real, empty folder", () => {
    expect(doctor(dir).gitignore_ok).toBe(false);
  });
});
