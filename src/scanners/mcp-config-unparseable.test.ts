import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanMcpConfig } from "./mcp-config.js";

let dir = "";
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("scanMcpConfig on a malformed file", () => {
  it("reports it without quoting the file (O-09)", () => {
    dir = mkdtempSync(join(tmpdir(), "hush-mcp-bad-"));
    writeFileSync(join(dir, ".mcp.json"), '{"env": {"DB_PASSWORD": hunter2}}');
    const result = scanMcpConfig(dir);
    expect(result.refs_ok).toBe(false);
    expect(result.findings[0]?.rule).toBe("mcp-config-unparseable");
    expect(JSON.stringify(result.findings)).not.toContain("hunter2");
  });
});
