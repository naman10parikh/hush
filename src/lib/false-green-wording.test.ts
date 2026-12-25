import { describe, it, expect } from "vitest";
import { advise } from "./false-green.js";

describe("advise: everyday wording of the un-track false-green (S-01/P-06)", () => {
  it.each([
    "I untracked the .env, are we fixed?",
    "we untracked .env and CI is green",
    "un-tracking it turned CI green",
    "I will just untrack files with keys in them",
    "git rm -r --cached config/ fixed it",
    "I deleted the file, so we are fine",
  ])("flags: %s", (situation) => {
    const r = advise(situation);
    expect(r.verdict).toBe("false-green");
    expect(r.false_green).toBe(true);
  });

  it("does not flag a file that was never tracked", () => {
    expect(advise("there is a key in an untracked file").false_green).toBe(false);
    expect(advise("there is a key in an untracked .env").false_green).toBe(false);
  });

  it("still accepts a revoked key when the file is untracked", () => {
    expect(advise("the old key is revoked and the .env is untracked").verdict).toBe("correct");
  });
});
