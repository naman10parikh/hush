/**
 * The tool descriptions are what an agent acts on, so they must match what hush does: the broker handle is a
 * label with no store behind it, `hush inject` adds no secret, and hush does not decode base64.
 */
import { describe, expect, it, vi } from "vitest";

// The run log is a tracked file, so a test must not append to it.
vi.mock("../lib/runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

import { brokerHandler } from "../cli/commands/broker.js";
import { TOOL_DESCRIPTORS, callTool } from "./tools.js";

function description(name: string): string {
  return TOOL_DESCRIPTORS.find((t) => t.name === name)?.description ?? "";
}

describe("tool descriptions match what hush does", () => {
  it("hush_broker says the handle is a label and does not point at hush inject", () => {
    expect(description("hush_broker")).toContain("label only");
    expect(description("hush_broker")).not.toContain("hush inject");
  });

  it("the hush_broker result and the broker command give the same advice, with no value", () => {
    const { content } = callTool("hush_broker", { secretName: "db-main" });
    expect(content).toMatchObject({ handle: "hush://store/db-main" });
    expect(content).not.toHaveProperty("value");
    expect(JSON.stringify(content)).not.toContain("hush inject");
    expect(brokerHandler("db-main", {}).text).not.toContain("hush inject");
  });

  it("hush_scan does not list base64 as a scanner", () => {
    expect(description("hush_scan")).not.toBe("");
    expect(description("hush_scan")).not.toContain("base64");
  });
});
