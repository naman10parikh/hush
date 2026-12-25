import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scaffold } from "./scaffold.js";
import { GITLEAKS_PINNED_VERSION } from "../scanners/gitleaks.js";
import { TRUFFLEHOG_PINNED_VERSION } from "../scanners/trufflehog.js";

describe("init --scanner writes a CI workflow that can run (O-03/P-05)", () => {
  let repo: string;
  let workflow: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "hush-ci-"));
    scaffold(repo, { scanner: true });
    workflow = readFileSync(join(repo, ".github", "workflows", "secret-scan.yml"), "utf8");
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("gives gitleaks-action the token and the read access it needs on a pull request", () => {
    expect(workflow).toContain("          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}");
    expect(workflow).toMatch(/^permissions:\n  contents: read\n  pull-requests: read\b/m);
    expect(workflow).not.toMatch(/: write\b/);
  });

  it("runs the pinned versions it names", () => {
    expect(workflow).toContain(`          GITLEAKS_VERSION: ${GITLEAKS_PINNED_VERSION}\n`);
    expect(workflow).toContain(`trufflesecurity/trufflehog@v${TRUFFLEHOG_PINNED_VERSION}\n`);
    expect(workflow).toContain(`          version: ${TRUFFLEHOG_PINNED_VERSION}\n`);
  });
});
