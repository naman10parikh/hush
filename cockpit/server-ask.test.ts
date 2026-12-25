/** The cockpit's ask route must pass a dash-first question through, and must report a CLI failure as an error. */
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 7795;
const BASE = `http://127.0.0.1:${PORT}`;

// Stands in for bin/hush, so the test needs no build and writes no run log.
// Like the real CLI, it refuses an unknown option that comes before `--`.
const STUB = `
const args = process.argv.slice(2);
const cut = args.indexOf("--");
const before = cut === -1 ? args : args.slice(0, cut);
if (before.some((a) => a.startsWith("-") && a !== "--json")) {
  process.stderr.write("error: unknown option\\n");
  process.exitCode = 1;
} else if (args.includes("not built")) {
  process.stderr.write("[hush] dist not found\\n");
  process.exitCode = 127;
} else {
  process.stdout.write(JSON.stringify({ verdict: "false-green" }) + "\\n");
}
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

async function ask(query: string) {
  const res = await fetch(`${BASE}/api/ask`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "advise", query }),
  });
  return res.json();
}

it("answers a dash-first question and reports a CLI failure as an error", async () => {
  const root = mkdtempSync(join(tmpdir(), "hush-cockpit-ask-"));
  mkdirSync(join(root, "cockpit"));
  mkdirSync(join(root, "bin"));
  copyFileSync(join(HERE, "server.mjs"), join(root, "cockpit", "server.mjs"));
  writeFileSync(join(root, "bin", "hush"), STUB, "utf8");

  const server = spawn(process.execPath, [join(root, "cockpit", "server.mjs")], {
    env: { ...process.env, HUSH_COCKPIT_PORT: String(PORT) },
    stdio: "ignore",
  });
  try {
    await waitForServer();
    expect((await ask("--cached: does git rm --cached fix it?")).result?.verdict).toBe("false-green");
    expect((await ask("not built")).error).toContain("dist not found");
  } finally {
    server.kill();
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
