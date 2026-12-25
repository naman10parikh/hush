/** --build-template must say why it failed when the e2b command is not installed. */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));

it("names the missing e2b command", () => {
  const root = mkdtempSync(join(tmpdir(), "hush-sandbox-build-"));
  try {
    // An empty stand-in for the e2b SDK, so nothing can be booted or billed.
    const sdk = join(root, "node_modules", "e2b");
    mkdirSync(sdk, { recursive: true });
    writeFileSync(join(sdk, "package.json"), JSON.stringify({ name: "e2b", type: "module", main: "index.js" }));
    writeFileSync(join(sdk, "index.js"), "export class CommandExitError extends Error {}\nexport const Sandbox = {};\n");
    copyFileSync(join(HERE, "run-in-sandbox.mjs"), join(root, "run-in-sandbox.mjs"));

    const run = spawnSync(process.execPath, [join(root, "run-in-sandbox.mjs"), "--build-template"], {
      encoding: "utf8",
      env: { ...process.env, E2B_API_KEY: "not-a-key", PATH: root }, // no e2b command in there
    });
    expect(run.stderr).toContain("could not run the e2b command");
    expect(run.status).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
