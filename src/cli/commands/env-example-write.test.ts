/** `hush env-example --write` must not wipe an existing schema when it found no vars. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

// The run log is a tracked file, so a test must not append to it.
vi.mock("../../lib/runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

import { envExampleHandler } from "./env-example.js";

it("keeps an existing .env.example when the folder is not a git repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "hush-envex-write-"));
  try {
    const target = join(dir, ".env.example");
    const schema = "# database\nDATABASE_URL=https://...\n";
    writeFileSync(target, schema, "utf8");
    expect(() => envExampleHandler(dir, { write: true })).toThrow(/left as it is/);
    expect(readFileSync(target, "utf8")).toBe(schema);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
