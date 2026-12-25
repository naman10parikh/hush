import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { gitleaksScan } from "./gitleaks.js";

const realPath = process.env.PATH;
const dirs: string[] = [];

afterEach(() => {
  process.env.PATH = realPath;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("gitleaks findings are redacted (O-09)", () => {
  it("masks a hex value that has no prefix and low entropy", () => {
    // Obviously fake: counts up twice. Hex stays under the entropy threshold.
    const value = "0123456789abcdef" + "0123456789abcde0";
    const bin = mkdtempSync(join(tmpdir(), "hush-fake-gl-"));
    dirs.push(bin);
    writeFileSync(
      join(bin, "report.json"),
      JSON.stringify([
        { RuleID: "generic-api-key", File: "a.ts", Match: `api_key = "${value}"`, Secret: value },
      ]),
    );
    // A stand-in gitleaks: prints a report and exits 1, as the real one does on a finding.
    writeFileSync(join(bin, "gitleaks"), `#!/bin/sh\ncat "${bin}/report.json"\nexit 1\n`, { mode: 0o755 });
    process.env.PATH = `${bin}${delimiter}${realPath}`;

    const result = gitleaksScan(bin, "detect");
    expect(result.findings).toHaveLength(1);
    expect(JSON.stringify(result.findings)).not.toContain(value);
    expect(result.findings[0]?.redacted_snippet).toContain("[REDACTED:generic-api-key]");
  });
});
