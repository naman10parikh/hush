import { describe, it, expect, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { builtinScan } from "./builtin.js";

let dir = "";
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("builtinScan reads files with non-ASCII names", () => {
  it("finds a key in a tracked and in an untracked file", () => {
    dir = mkdtempSync(join(tmpdir(), "hush-names-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    git("init", "-q");
    git("config", "core.quotePath", "true");
    // Fake, built from parts, with no dummy marker (the working-tree scan skips those).
    const line = "KEY=" + "sk-ant-" + "a1b2c3d4e5f6g7h8" + "\n";
    writeFileSync(join(dir, "caf\u00e9.env"), line);
    git("add", ".");
    writeFileSync(join(dir, "na\u00efve.env"), line);

    const sources = builtinScan(dir)
      .findings.filter((f) => f.rule === "anthropic-api-key")
      .map((f) => f.source)
      .sort();
    expect(sources).toEqual(["working-tree", "working-tree-untracked"]);
  });
});
