/** Two eval requests at once must share one run, and a stuck run must be stopped and reported. */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 7796;
const BASE = `http://127.0.0.1:${PORT}`;

// Stands in for eval/run.mjs: notes that it started, then grades nothing for a long time.
const STUCK_RUNNER = `
import { appendFileSync } from "node:fs";
appendFileSync(new URL("./starts.log", import.meta.url), "x");
setTimeout(() => {}, 15_000);
`;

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

async function evals() {
  const res = await fetch(`${BASE}/api/evals`, { signal: AbortSignal.timeout(10_000) });
  return res.json();
}

it("shares one run between two requests and stops a stuck run", async () => {
  const root = mkdtempSync(join(tmpdir(), "hush-cockpit-evals-"));
  mkdirSync(join(root, "cockpit"));
  mkdirSync(join(root, "eval"));
  // The copy gets a short limit, so the test does not wait two minutes.
  const source = readFileSync(join(HERE, "server.mjs"), "utf8");
  writeFileSync(
    join(root, "cockpit", "server.mjs"),
    source.replace("EVAL_TIMEOUT_MS = 120_000", "EVAL_TIMEOUT_MS = 3_000"),
    "utf8",
  );
  writeFileSync(join(root, "eval", "run.mjs"), STUCK_RUNNER, "utf8");

  const server = spawn(process.execPath, [join(root, "cockpit", "server.mjs")], {
    env: { ...process.env, HUSH_COCKPIT_PORT: String(PORT) },
    stdio: "ignore",
  });
  try {
    await waitForServer();
    const [first, second] = await Promise.all([evals(), evals()]);
    expect(first.available).toBe(false);
    expect(first.reason).toContain("was stopped");
    expect(second).toEqual(first);
    expect(readFileSync(join(root, "eval", "starts.log"), "utf8")).toBe("x");
  } finally {
    server.kill();
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
