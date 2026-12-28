/** The cockpit must refuse another site's page and a rebound host name, and still answer its own page. */
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 7831;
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

/** node:http, because fetch cannot set Host. Resolves to the status code. */
function call(method: string, path: string, headers: Record<string, string>): Promise<number | undefined> {
  return new Promise((done, fail) => {
    const req = request(`${BASE}${path}`, { method, headers }, (res) => {
      res.resume();
      res.on("end", () => done(res.statusCode));
    });
    req.on("error", fail);
    req.end(method === "POST" ? JSON.stringify({ mode: "advise", query: "hello" }) : undefined);
  });
}

it("refuses another site and a rebound host, and answers its own page", async () => {
  // A copy in a temp folder with a stand-in CLI, so the test needs no build and writes no run log.
  const root = mkdtempSync(join(tmpdir(), "hush-cockpit-origin-"));
  mkdirSync(join(root, "cockpit"));
  mkdirSync(join(root, "bin"));
  mkdirSync(join(root, "cockpit", "public"));
  writeFileSync(join(root, "cockpit", "public", "index.html"), "<h1>hush</h1>", "utf8");
  copyFileSync(join(HERE, "server.mjs"), join(root, "cockpit", "server.mjs"));
  writeFileSync(join(root, "bin", "hush"), 'process.stdout.write("{}");', "utf8");

  const server = spawn(process.execPath, [join(root, "cockpit", "server.mjs")], {
    env: { ...process.env, HUSH_COCKPIT_PORT: String(PORT) },
    stdio: "ignore",
  });
  try {
    await waitForServer();
    expect(await call("GET", "/api/evals", { "sec-fetch-site": "cross-site" })).toBe(403);
    expect(await call("POST", "/api/ask", { origin: "http://evil.example", "content-type": "text/plain" })).toBe(403);
    expect(await call("GET", "/api/runs", { host: `evil.example:${PORT}` })).toBe(403);
    expect(await call("GET", "/", { host: `evil.example:${PORT}` })).toBe(403);
    expect(await call("POST", "/", { "sec-fetch-site": "same-site" })).toBe(403); // a page on another port of this Mac

    const own = { origin: BASE, "sec-fetch-site": "same-origin", "content-type": "application/json" };
    expect(await call("POST", "/api/ask", own)).toBe(200);
    expect(await call("GET", "/api/runs", { host: `localhost:${PORT}` })).toBe(200);
    expect(await call("GET", "/api/runs", { host: `[::1]:${PORT}` })).toBe(200);
    expect(await call("GET", "/", { "sec-fetch-site": "cross-site" })).toBe(200); // a link to the page still opens it
  } finally {
    server.kill();
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
