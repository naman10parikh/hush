/** A list item, bold text or a quote that wraps over a line break must stay in one piece. */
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

it("keeps wrapped list items, bold text and quotes together, and leaves code lines alone", () => {
  const md = [
    "1. **Rotate every key",
    "   now.**",
    "2. Scrub.",
    "",
    "> **Never",
    "> log it.**",
    "",
    "```bash",
    "one",
    "two",
    "```",
  ].join("\n");
  expect(render(md).split("\n")).toEqual([
    "<ol>",
    "<li><strong>Rotate every key now.</strong></li>",
    "<li>Scrub.</li>",
    "</ol>",
    "<blockquote><strong>Never log it.</strong></blockquote>",
    '<pre class="codeblock"><code>',
    "one",
    "two",
    "</code></pre>",
  ]);
});

it("pairs bold stars correctly in a wrapped paragraph when the bold text holds italics", () => {
  expect(render("**Test the *exact* backend\nafter a bump** and pin a **known\ntriple** too.")).toBe(
    "<p><strong>Test the <em>exact</em> backend after a bump</strong> and pin a <strong>known triple</strong> too.</p>",
  );
});
