/** The masthead must follow a refreshed run log and a re-run of the evals. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = readFileSync(join(HERE, "public", "app.js"), "utf8");
const tick = () => new Promise((r) => setTimeout(r, 0));

it("updates the masthead when a refresh finds a leak or a failed eval", async () => {
  const els = new Map<string, any>();
  const get = (sel: string) => {
    if (!els.has(sel)) {
      els.set(sel, { innerHTML: "", textContent: "", addEventListener() {}, querySelectorAll: () => [] });
    }
    return els.get(sel);
  };
  const evals = (status: string) => ({
    available: true,
    ci_green: status === "PASS",
    f1: null,
    acceptance: status,
    tasks: [{ id: "GT-15", level: "L1", status, detail: "acceptance" }],
  });
  const replies: Record<string, unknown> = {
    "/api/runs": { runs: [], summary: { total: 1, totalFindings: 0, byCmd: {} }, leaks: 0 },
    "/api/evals": evals("PASS"),
  };
  const app: any = createContext({
    document: { querySelector: get, querySelectorAll: () => [] },
    location: { hash: "" },
    history: { replaceState() {} },
    fetch: (path: string) =>
      path in replies
        ? Promise.resolve({ ok: true, json: async () => replies[path] })
        : new Promise(() => {}),
  });
  runInContext(APP, app);
  await tick();
  expect(get("#stat-redact").textContent).toBe("clean");
  expect(get("#stat-evals").textContent).toBe("1/1");

  replies["/api/runs"] = { runs: [], summary: { total: 2, totalFindings: 0, byCmd: {} }, leaks: 1 };
  replies["/api/evals"] = evals("FAIL");
  await app.loadRuns();
  await app.loadEvals(true);
  expect(get("#stat-redact").textContent).toBe(1);
  expect(get("#stat-runs").textContent).toBe(2);
  expect(get("#stat-evals").textContent).toBe("0/1");
  expect(get("#stat-accept").textContent).toBe("FAIL");
});
