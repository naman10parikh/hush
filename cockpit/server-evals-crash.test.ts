/** An eval runner that crashes before grading must be reported as unavailable, with its error. */
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 7797;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) throw new Error("cockpit server did not boot");
    await new Promise((r) => setTimeout(r, 100));
  }
}

it("says why nothing was graded when the build is missing", async () => {
  const root = mkdtempSync(join(tmpdir(), "hush-cockpit-crash-"));
  mkdirSync(join(root, "cockpit"));
  mkdirSync(join(root, "eval"));
  copyFileSync(join(HERE, "server.mjs"), join(root, "cockpit", "server.mjs"));
  // Like the real runner in a clone that was never built.
  writeFileSync(join(root, "eval", "run.mjs"), 'import "../dist/lib/false-green.js";\n', "utf8");

  const server = spawn(process.execPath, [join(root, "cockpit", "server.mjs")], {
    env: { ...process.env, HUSH_COCKPIT_PORT: String(PORT) },
    stdio: "ignore",
  });
  try {
    await waitForServer();
    const data = await (await fetch(`${BASE}/api/evals`)).json();
    expect(data.available).toBe(false);
    expect(data.reason).toContain("Cannot find module");
  } finally {
    server.kill();
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
