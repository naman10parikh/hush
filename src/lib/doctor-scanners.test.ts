import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctor } from "./doctor.js";

let repo = "";

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "hush-doctor-scanners-"));
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

const withHook = (url: string, id: string): boolean => {
  writeFileSync(
    join(repo, ".pre-commit-config.yaml"),
    `repos:\n  - repo: ${url}\n    rev: v1\n    hooks:\n      - id: ${id}\n`,
    "utf8",
  );
  return doctor(repo).scanners_present;
};

it("does not count a pre-commit config that only runs a formatter", () => {
  expect(withHook("https://github.com/psf/black", "black")).toBe(false);
});

it("counts a pre-commit config that runs gitleaks", () => {
  expect(withHook("https://github.com/gitleaks/gitleaks", "gitleaks")).toBe(true);
});
