/** The CLI must not print back a key that was typed where a job, a path or a command belongs (O-09). */
import { expect, it, vi } from "vitest";

// The run log is a tracked file, so a test must not append to it.
vi.mock("../lib/runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

it("masks the key, and leaves an ordinary path readable", async () => {
  let printed = "";
  for (const out of [process.stdout, process.stderr]) {
    vi.spyOn(out, "write").mockImplementation((chunk) => (printed += String(chunk)) !== "");
  }
  process.argv = ["node", "hush", "tool", "scanning"]; // the CLI runs its arguments on import
  const { buildProgram } = await import("./index.js");
  const hush = async (...args: string[]): Promise<string> => {
    printed = "";
    await buildProgram().parseAsync(["node", "hush", ...args]).catch(() => undefined); // a usage error prints, then throws
    return printed;
  };

  // Fake, built from parts so no key-shaped literal sits in the source.
  const key = ["sk", "ant", "Zq9".repeat(8)].join("-");
  for (const args of [["tool", key], ["tool", "--json", key], ["scan", key], ["doctor", key], ["env-example", key], [key]]) {
    const out = await hush(...args);
    expect(out).toContain("[REDACTED:anthropic-api-key]");
    expect(out).not.toContain(key);
  }
  const path = "packages/dashboard/src/OAuthCallbackHandler";
  expect(await hush("doctor", path)).toContain(path);
});
