/** `hush inject` must never report success for a child that did not start or was killed. */
import { describe, expect, it, vi } from "vitest";

// The run log is a tracked file, so a test must not append to it.
vi.mock("../../lib/runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

import { appendRun } from "../../lib/runlog.js";
import { injectHandler } from "./inject.js";

describe("inject exit code", () => {
  it("passes the child's own exit code through", () => {
    expect(injectHandler([process.execPath, "-e", "process.exit(0)"], {}).exitCode).toBe(0);
    expect(injectHandler([process.execPath, "-e", "process.exit(3)"], {}).exitCode).toBe(3);
  });

  it("returns 127 and logs an error when the command does not exist", () => {
    const result = injectHandler(["hush-no-such-command"], {});
    expect(result.exitCode).toBe(127);
    expect(result.text).toContain("could not start");
    expect(appendRun).toHaveBeenLastCalledWith(expect.objectContaining({ outcome: "error" }));
  });

  it.skipIf(process.platform === "win32")("returns 128 plus the signal number when the child is killed", () => {
    const result = injectHandler([process.execPath, "-e", "process.kill(process.pid, 'SIGKILL')"], {});
    expect(result.exitCode).toBe(137);
    expect(result.text).toContain("killed by SIGKILL");
  });
});
