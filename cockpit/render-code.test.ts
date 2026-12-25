/** Text inside inline code must be shown exactly as it is written. */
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

it("leaves stars and links inside inline code alone", () => {
  expect(render("**Keep `.env*` out**, see `a *b* [x](https://example.com)`.")).toBe(
    "<p><strong>Keep <code>.env*</code> out</strong>, see <code>a *b* [x](https://example.com)</code>.</p>",
  );
});
