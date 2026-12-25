import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { containsSecretByPrefix } from "./redact.js";

const HOOK = fileURLToPath(new URL("../../.claude/hooks/secret-scan-gate.js", import.meta.url));

// Joined at run time so no key header sits in this file.
const header = (label: string): string => ["-----BEGIN", label].join(" ") + "-----";

describe("private key headers", () => {
  it("finds a PGP private key block", () => {
    expect(containsSecretByPrefix(header("PGP PRIVATE KEY BLOCK"))).toBe(true);
  });

  it("is blocked by the hook when written into a file", () => {
    const tool_input = { file_path: "signing.asc", content: header("PGP PRIVATE KEY BLOCK") };
    const input = JSON.stringify({ tool_name: "Write", tool_input });
    expect(spawnSync(process.execPath, [HOOK], { input }).status).toBe(2);
  });

  it("still finds an RSA key and leaves a PGP public key alone", () => {
    expect(containsSecretByPrefix(header("RSA PRIVATE KEY"))).toBe(true);
    expect(containsSecretByPrefix(header("PGP PUBLIC KEY BLOCK"))).toBe(false);
  });
});
