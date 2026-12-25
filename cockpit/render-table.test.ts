/** An escaped pipe in a table row is text, so a piped command stays in one cell. */
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const SERVER = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "server.mjs")).href;

/** Importing the server starts it, so it runs in a child, on any free port. */
function render(md: string): string {
  const code =
    `const m = await import(${JSON.stringify(SERVER)});` +
    `console.log(JSON.stringify(m.renderMarkdown(${JSON.stringify(md)})));` +
    `process.exit(0);`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf8",
    env: { ...process.env, HUSH_COCKPIT_PORT: "0" },
  });
  return JSON.parse(out.trim().split("\n").pop() ?? "null");
}

it("keeps a command with escaped pipes in one cell", () => {
  expect(render("| P-01 | `git ls-files \\| grep env` |")).toBe(
    '<div class="tr"><span class="td">P-01</span><span class="td"><code>git ls-files | grep env</code></span></div>',
  );
});
