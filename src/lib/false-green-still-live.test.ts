import { describe, it, expect } from "vitest";
import { advise } from "./false-green.js";

describe("advise never calls a key that is still live correct (O-04)", () => {
  it("says rotate-first when the old key still works or nobody rotated it", () => {
    for (const s of [
      "new key issued but the old one still works",
      "new key issued but the old one is still working",
      "new key deployed, the old key is still active",
      "nobody has rotated the key",
    ]) {
      expect(advise(s).verdict).toBe("rotate-first");
    }
  });

  it("still accepts a finished rotation when it is the new key that works", () => {
    for (const s of [
      "the key was rotated, the old one is revoked and the new one still works",
      "the key was rotated, the old key is dead and new one still works",
    ]) {
      expect(advise(s).verdict).toBe("correct");
    }
  });
});
