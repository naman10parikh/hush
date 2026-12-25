/** The cockpit must withhold and count EVERY leaking run-log line, not every other one (O-09). */
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 7794;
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

it("withholds and counts two leaking lines in a row", async () => {
  // The server reads logs/ next to itself, so run a copy in a temp folder.
  const root = mkdtempSync(join(tmpdir(), "hush-cockpit-runs-"));
  mkdirSync(join(root, "cockpit"));
  mkdirSync(join(root, "logs"));
  copyFileSync(join(HERE, "server.mjs"), join(root, "cockpit", "server.mjs"));
  // Built at run time so no secret-shaped literal sits in the source.
  const fakeKey = ["sk", "ant", "DUMMY".repeat(6)].join("-");
  const leak = JSON.stringify({ cmd: fakeKey, outcome: "ok" });
  const clean = JSON.stringify({ cmd: "scan", outcome: "ok" });
  writeFileSync(join(root, "logs", "runs.jsonl"), [clean, leak, leak].join("\n") + "\n", "utf8");

  const server = spawn(process.execPath, [join(root, "cockpit", "server.mjs")], {
    env: { ...process.env, HUSH_COCKPIT_PORT: String(PORT) },
    stdio: "ignore",
  });
  try {
    await waitForServer();
    const data = await (await fetch(`${BASE}/api/runs`)).json();
    expect(data.leaks).toBe(2);
    expect(data.runs).toHaveLength(1);
  } finally {
    server.kill();
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
