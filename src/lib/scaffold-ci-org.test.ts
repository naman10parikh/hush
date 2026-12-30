import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scaffold } from "./scaffold.js";

describe("init --scanner in a repository that an organisation owns (O-03)", () => {
  it("passes gitleaks-action the licence key it asks an organisation for, and says so", () => {
    const repo = mkdtempSync(join(tmpdir(), "hush-ci-org-"));
    try {
      const file = ".github/workflows/secret-scan.yml";
      const steps = scaffold(repo, { scanner: true });
      expect(readFileSync(join(repo, file), "utf8")).toContain(
        "          GITLEAKS_LICENSE: ${{ secrets.GITLEAKS_LICENSE }}",
      );
      expect(steps.find((s) => s.file === file)?.note).toContain("GITLEAKS_LICENSE");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
