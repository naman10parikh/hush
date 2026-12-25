/** `hush inject` must not echo a secret that the shell expanded into the child's arguments (O-09). */
import { expect, it, vi } from "vitest";

// The run log is a tracked file, so a test must not append to it.
vi.mock("../../lib/runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

import { injectHandler } from "./inject.js";

it("redacts a secret-shaped argument in both the json and the text output", () => {
  // Built at run time so no secret-shaped literal sits in the source.
  const fakeKey = ["sk", "ant", "DUMMY".repeat(6)].join("-");
  const result = injectHandler([process.execPath, "-e", "process.exit(0)", fakeKey], {});
  expect(result.exitCode).toBe(0);
  expect(JSON.stringify(result.json)).not.toContain(fakeKey);
  expect(result.text).not.toContain(fakeKey);
  expect(result.text).toContain("[REDACTED:anthropic-api-key]");
});
