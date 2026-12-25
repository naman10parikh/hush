import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { containsSecretByPrefix, redact } from "./redact.js";

const HOOK = fileURLToPath(new URL("../../.claude/hooks/secret-scan-gate.js", import.meta.url));

// Fake keys, joined at run time so no key-shaped literal sits in this file.
const FAKE_BODY = "Ab3_dE5-gH7_jK9-mN1_pQ3";

describe("OpenAI keys with - or _ in the body", () => {
  for (const kind of ["proj", "svcacct", "admin"]) {
    it(`finds and names an sk-${kind}- key`, () => {
      const key = ["sk", kind, FAKE_BODY].join("-");
      expect(containsSecretByPrefix(key)).toBe(true);
      expect(redact(`k: ${key}`)).toBe("k: [REDACTED:openai-api-key]");
    });
  }

  it("leaves an ordinary hyphenated name alone", () => {
    expect(containsSecretByPrefix("task-admin-dashboard-container")).toBe(false);
  });

  it("is blocked by the hook when written into .mcp.json", () => {
    const content = JSON.stringify({ env: { K: ["sk", "proj", FAKE_BODY].join("-") } });
    const input = JSON.stringify({ tool_name: "Write", tool_input: { file_path: ".mcp.json", content } });
    expect(spawnSync(process.execPath, [HOOK], { input }).status).toBe(2);
  });

  it("still finds the older plain form", () => {
    expect(containsSecretByPrefix(["sk", "Ab3dE5gH7jK9mN1pQ3"].join("-"))).toBe(true);
  });
});
