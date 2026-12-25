/** A failed run log refresh must not leave an earlier "Redaction clean" on screen. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = readFileSync(join(HERE, "public", "app.js"), "utf8");
const tick = () => new Promise((r) => setTimeout(r, 0));

it("clears the redaction note and the old rows when the refresh fails", async () => {
  const els = new Map<string, any>();
  const get = (sel: string) => {
    if (!els.has(sel)) {
      els.set(sel, { innerHTML: "", textContent: "", addEventListener() {}, querySelectorAll: () => [] });
    }
    return els.get(sel);
  };
  let serverUp = true;
  const runs = {
    runs: [{ ts: "2026-01-01T00:00:00.000Z", cmd: "scan", outcome: "ok" }],
    summary: { total: 1, totalFindings: 0, byCmd: { scan: 1 } },
    leaks: 0,
  };
  const app: any = createContext({
    document: { querySelector: get, querySelectorAll: () => [] },
    location: { hash: "" },
    history: { replaceState() {} },
    fetch: (path: string) => {
      if (path !== "/api/runs") return new Promise(() => {});
      if (!serverUp) return Promise.reject(new Error("server stopped"));
      return Promise.resolve({ ok: true, json: async () => runs });
    },
  });
  runInContext(APP, app);
  await tick();
  await app.loadRuns();
  expect(get("#runs-redact-note").innerHTML).toContain("Redaction clean");

  serverUp = false;
  await app.loadRuns();
  expect(get("#runs-summary").innerHTML).toContain("Runs unavailable");
  expect(get("#runs-redact-note").innerHTML).toBe("");
  expect(get("#runs-table").innerHTML).toBe("");
  expect(get("#stat-redact").textContent).not.toBe("clean");
});
