import { describe, it, expect } from "vitest";
import { advise } from "./false-green.js";

describe("advise flags a deleted or removed file as a false-green (S-01/P-06)", () => {
  it.each([
    "I removed the .env from the repo, CI is green now",
    "I removed .env",
    "I deleted the file with our API key, CI is green",
    "I removed the file",
    "I deleted the .env",
  ])("%s", (situation) => {
    const r = advise(situation);
    expect(r.verdict).toBe("false-green");
    expect(r.false_green).toBe(true);
    expect(r.brain_refs).toContain("P-06");
  });
});
