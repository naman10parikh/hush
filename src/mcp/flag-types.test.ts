/** A flag of the wrong type must be refused, not dropped. */
import { expect, it } from "vitest";
import { callTool } from "./tools.js";

it("refuses a flag sent as text instead of ignoring it", () => {
  expect(() => callTool("hush_scan", { path: "/hush-no-such-path", history: "true" })).toThrow(/history/);
  expect(() => callTool("hush_rotate_plan", { secretRef: "db", liveConnections: "true" })).toThrow(
    /liveConnections/,
  );
});

it("still accepts a real flag and an absent one", () => {
  expect(callTool("hush_rotate_plan", { secretRef: "db", liveConnections: true }).content).toMatchObject({
    alternating_users: true,
  });
  expect(callTool("hush_rotate_plan", { secretRef: "db" }).content).toMatchObject({ alternating_users: false });
});
