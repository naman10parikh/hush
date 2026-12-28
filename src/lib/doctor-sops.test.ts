import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctor } from "./doctor.js";

const KEY_A = `age1${"q".repeat(20)}a`;
const KEY_B = `age1${"q".repeat(20)}c`;
let repo = "";

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "hush-doctor-sops-"));
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

const breakglass = (body: string): boolean => {
  writeFileSync(join(repo, ".sops.yaml"), body, "utf8");
  return doctor(repo).sops_breakglass;
};

it("does not count one key used by two rules as two recipients", () => {
  const rule = (path: string): string => `  - path_regex: ${path}/.*\n    age: ${KEY_A}\n`;
  expect(breakglass(`creation_rules:\n${rule("prod")}${rule("dev")}`)).toBe(false);
});

it("does not count a key that is only in a comment", () => {
  expect(breakglass(`creation_rules:\n  - age: ${KEY_A}\n# old key: ${KEY_B}\n`)).toBe(false);
});

it("wants two recipients in every rule, since sops uses one rule per file", () => {
  const rule = (path: string, key: string): string => `  - path_regex: ${path}/.*\n    age: ${key}\n`;
  expect(breakglass(`creation_rules:\n${rule("prod", KEY_A)}${rule("dev", KEY_B)}`)).toBe(false);
  expect(breakglass(`creation_rules:\n${rule("prod", `${KEY_A},${KEY_B}`)}${rule("dev", KEY_B)}`)).toBe(false);
});

it("follows a key that is named once and reused", () => {
  const rule = "  - key_groups:\n      - age:\n          - *admin\n          - *server\n";
  expect(breakglass(`keys:\n  - &admin ${KEY_A}\n  - &server ${KEY_B}\ncreation_rules:\n${rule}`)).toBe(true);
});

it("still accepts two different recipients", () => {
  expect(breakglass(`creation_rules:\n  - age: >-\n      ${KEY_A},\n      ${KEY_B}\n`)).toBe(true);
});
