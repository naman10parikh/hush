/** A key pasted as the argument must never come back in a command's output (O-09). */
import { describe, expect, it, vi } from "vitest";

// The run log is a tracked file, so a test must not append to it.
vi.mock("../../lib/runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

import { brokerHandler } from "./broker.js";
import { remediateHandler } from "./remediate.js";
import { rotatePlanHandler } from "./rotate-plan.js";

const FAKE_KEY = ["sk", "ant", "DUMMY0000DUMMY"].join("-");

describe("a pasted key is not echoed", () => {
  it("remediate and rotate-plan redact it in text and json", () => {
    for (const result of [
      remediateHandler(`found ${FAKE_KEY} in config.ts`, {}),
      rotatePlanHandler(FAKE_KEY, {}),
    ]) {
      expect(result.text).not.toContain(FAKE_KEY);
      expect(JSON.stringify(result.json)).not.toContain(FAKE_KEY);
      expect(result.text).toContain("[REDACTED:");
    }
  });

  it("broker refuses a key given as a name, without quoting it", () => {
    for (const name of [FAKE_KEY, `${FAKE_KEY}.x`]) {
      let message = "";
      try {
        brokerHandler(name, {});
      } catch (err) {
        message = err instanceof Error ? err.message : String(err);
      }
      expect(message).toContain("secret value");
      expect(message).not.toContain(FAKE_KEY);
    }
  });

  it("plain names and file paths are kept", () => {
    expect(remediateHandler("src/config.ts", {}).text).toContain("src/config.ts");
    expect(brokerHandler("db-main", {}).text).toContain("hush://store/db-main");
  });
});
