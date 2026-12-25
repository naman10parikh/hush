/** A failed kill must be reported, and must not replace the acceptance test's own exit code. */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));

// Stands in for the e2b SDK, so nothing is booted or billed.
const SDK = `
export class CommandExitError extends Error {
  exitCode = 3;
}
export const Sandbox = {
  create: async () => ({
    sandboxId: "sbx-test",
    commands: { run: async () => { throw new CommandExitError("exit 3"); } },
    kill: async () => { throw new Error("kill refused"); },
  }),
};
`;

it("keeps the test's exit code when the kill fails", () => {
  const root = mkdtempSync(join(tmpdir(), "hush-sandbox-kill-"));
  try {
    const sdk = join(root, "node_modules", "e2b");
    mkdirSync(sdk, { recursive: true });
    writeFileSync(join(sdk, "package.json"), JSON.stringify({ name: "e2b", type: "module", main: "index.js" }));
    writeFileSync(join(sdk, "index.js"), SDK);
    copyFileSync(join(HERE, "run-in-sandbox.mjs"), join(root, "run-in-sandbox.mjs"));

    const run = spawnSync(process.execPath, [join(root, "run-in-sandbox.mjs"), "--boot"], {
      encoding: "utf8",
      env: { ...process.env, E2B_API_KEY: "not-a-key" },
    });
    expect(run.stderr).toContain("kill refused");
    expect(run.stdout).toContain("acceptance exited 3");
    expect(run.status).toBe(3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
