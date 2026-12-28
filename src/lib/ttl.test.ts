/** The expiry of a handle is the one that was asked for, or the call is refused. It used to become 5 minutes in silence. */
import { describe, expect, it, vi } from "vitest";

// The run log is a tracked file, so a test must not append to it.
vi.mock("./runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

import { brokerHandler } from "../cli/commands/broker.js";
import { callTool } from "../mcp/tools.js";

/** Both faces of the broker, each as the number of milliseconds until the expiry. */
const faces: ((ttl: unknown) => number)[] = [
  (ttl) => Date.parse((brokerHandler("db", { ttl: ttl as string }).json as { expiresAt: string }).expiresAt) - Date.now(),
  (ttl) => Date.parse((callTool("hush_broker", { secretName: "db", ttl }).content as { expiresAt: string }).expiresAt) - Date.now(),
];

describe.each([["the command", faces[0]!], ["the MCP tool", faces[1]!]])("ttl in %s", (_, expiry) => {
  it.each([["30s", 30_000], ["5m", 300_000], [" 1 h ", 3_600_000], [undefined, 300_000]])("reads %j", (ttl, ms) => {
    expect(Math.abs(expiry(ttl) - ms)).toBeLessThan(1000);
  });

  it.each([30, "30", "1d", "90", "", "0m", "-5m", "1.5h", "5m1s", "99999999999999h", "9".repeat(400) + "s", { m: 5 }])("refuses %j", (ttl) => {
    expect(() => expiry(ttl)).toThrow(/invalid ttl .* Use a whole number and a unit/);
  });
});
