/** The cockpit must never paint an answer to an older question, or draw it in the other mode's card. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = readFileSync(join(HERE, "public", "app.js"), "utf8");
const tick = () => new Promise((r) => setTimeout(r, 0));

function fakeElement(dataset: Record<string, string> = {}): any {
  const handlers: Record<string, () => void> = {};
  return {
    innerHTML: "",
    textContent: "",
    value: "",
    dataset,
    handlers,
    classList: { toggle() {} },
    addEventListener: (type: string, fn: () => void) => {
      handlers[type] = fn;
    },
    querySelectorAll: () => [],
  };
}

function boot() {
  const els = new Map<string, any>();
  const get = (sel: string) => {
    if (!els.has(sel)) els.set(sel, fakeElement());
    return els.get(sel);
  };
  const modes = [fakeElement({ mode: "advise" }), fakeElement({ mode: "tool" })];
  const answers: Array<(result: unknown) => void> = [];
  const app: any = createContext({
    document: {
      querySelector: get,
      querySelectorAll: (sel: string) => (sel === "#ask-mode button" ? modes : []),
    },
    location: { hash: "" },
    history: { replaceState() {} },
    // Every request waits until the test answers it.
    fetch: (path: string) =>
      new Promise((resolve) => {
        if (path === "/api/ask") {
          answers.push((result) => resolve({ ok: true, json: async () => ({ result }) }));
        }
      }),
  });
  runInContext(APP, app);
  return { app, get, modes, answers };
}

it("keeps the newest answer when an older one arrives last", async () => {
  const { app, get, answers } = boot();
  get("#ask-input").value = "first";
  app.doAsk();
  get("#ask-input").value = "second";
  app.doAsk();
  answers[1]!({ verdict: "rotate-first", doctrine: "SECOND" });
  await tick();
  answers[0]!({ verdict: "correct", doctrine: "FIRST" });
  await tick();
  expect(get("#ask-answer").innerHTML).toContain("SECOND");
  expect(get("#ask-answer").innerHTML).not.toContain("FIRST");
});

it("drops an answer that arrives after the mode was switched", async () => {
  const { app, get, modes, answers } = boot();
  get("#ask-input").value = "does git rm --cached fix it?";
  app.doAsk();
  modes[1].handlers.click();
  answers[0]!({ verdict: "false-green", doctrine: "ROTATE" });
  await tick();
  expect(get("#ask-answer").innerHTML).toBe("");
});
