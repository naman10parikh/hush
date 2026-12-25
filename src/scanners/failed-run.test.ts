import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { gitleaksScan } from "./gitleaks.js";
import { trufflehogVerify } from "./trufflehog.js";

const realPath = process.env.PATH;
let bin = "";

/** Put a stand-in scanner first on PATH. */
function fake(name: string, body: string): void {
  writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

beforeEach(() => {
  bin = mkdtempSync(join(tmpdir(), "hush-fake-bin-"));
  process.env.PATH = `${bin}${delimiter}${realPath}`;
});

afterEach(() => {
  process.env.PATH = realPath;
  rmSync(bin, { recursive: true, force: true });
});

describe("a scanner run that fails is not a clean scan", () => {
  it("notes a gitleaks run that stops with no report", () => {
    fake("gitleaks", "echo 'unable to load config' >&2\nexit 1");
    expect(gitleaksScan(bin, "detect").note).toMatch(/gitleaks run failed/);
  });

  it("notes a gitleaks run that fails but still writes an empty report", () => {
    fake("gitleaks", "echo '[]'\nexit 1");
    expect(gitleaksScan(bin, "detect").note).toMatch(/gitleaks run failed/);
  });

  it("gives no note when gitleaks finds nothing and exits 0", () => {
    fake("gitleaks", "echo '[]'");
    expect(gitleaksScan(bin, "detect").note).toBeUndefined();
  });

  it("notes a trufflehog run that stops", () => {
    fake("trufflehog", "echo 'fatal' >&2\nexit 1");
    expect(trufflehogVerify(bin).note).toMatch(/trufflehog run failed/);
  });

  it("keeps every gitleaks finding when the report is over 1 MB", () => {
    const report = Array.from({ length: 2000 }, (_, i) => ({
      RuleID: "some-rule",
      File: `f${i}.ts`,
      Match: "m",
      Pad: "x".repeat(1000),
    }));
    writeFileSync(join(bin, "report.json"), JSON.stringify(report));
    fake("gitleaks", `cat "${bin}/report.json"\nexit 1`);
    expect(gitleaksScan(bin, "detect").findings).toHaveLength(2000);
  });
});
