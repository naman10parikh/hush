/** Whatever a brain file or an answer says, the page shows it as text: it can add no tag, attribute or script link. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));

let seed = 20261228;
const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n; // seeded, so a failure repeats
const PIECES = [
  "<img src=x onerror=alert(1)>", "<script>", "</script>", '" onclick="alert(1)', " onclick=location='javascript:x' y",
  "[a](javascript:alert)", "[a](https:x onclick=location='x' y)", "[a](https://a.example)", "[[", "]]", "[[a]]", "[[a|b]]", "[[a[z]] ",
  "[", "](https:x onclick=alert y)", "](", ")", "|", "`", "```", "*", "**", "> ", "- ", "1. ", "# ", "---", "&lt;b&gt;", "&#39;",
  "\n", "\n", "\n\n", " ", "a", "é", "👧", "\u{e000}0\u{e000}", "\u{2028}", "\\",
];
const TEXTS = Array.from({ length: 1500 }, () =>
  Array.from({ length: 1 + rnd(12) }, () => PIECES[rnd(PIECES.length)]).join(""),
);

it("renders 1,500 generated notes with the renderer's own tags only", () => {
  // Importing the server starts it, so it runs in a child, on any free port.
  const code =
    `const m = await import(${JSON.stringify(pathToFileURL(join(HERE, "server.mjs")).href)});` +
    `let s = ""; for await (const c of process.stdin) s += c;` +
    `process.stdout.write("\\n" + JSON.stringify(JSON.parse(s).map(m.renderMarkdown)), () => process.exit(0));`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf8",
    input: JSON.stringify(TEXTS),
    env: { ...process.env, HUSH_COCKPIT_PORT: "0" },
    maxBuffer: 2 ** 26,
  });
  const html: string[] = JSON.parse(out.trim().split("\n").pop() ?? "null");
  const OWN = new RegExp(
    [
      "</?(?:h[1-6]|p|pre|code|strong|em|blockquote|ul|ol|li|hr|div|span|a)>",
      '<(?:div|span|pre) class="(?:tr|td|codeblock)">',
      '<a class="wikilink" data-wiki="[^"]*" href="#brain/[^"]*">',
      '<a href="https?:[^"]*" target="_blank" rel="noopener noreferrer">',
    ].join("|"),
    "g",
  );
  const broken = TEXTS.filter((_, i) => /[<>"']/.test(html[i]!.replace(OWN, "")));
  expect(broken.slice(0, 5)).toEqual([]);
});

it("escapes every character that could end a tag or an attribute in the page's own code", () => {
  const el = { innerHTML: "", addEventListener() {}, querySelectorAll: () => [] };
  const app = createContext({
    document: { querySelector: () => el, querySelectorAll: () => [] },
    location: { hash: "" },
    history: { replaceState() {} },
    fetch: () => new Promise(() => {}),
  });
  runInContext(readFileSync(join(HERE, "public", "app.js"), "utf8"), app);
  const escape: (s: string) => string = runInContext("escapeHtml", app);
  const back: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };
  const broken = TEXTS.filter((text) => {
    const safe = escape(text);
    return /[<>"']/.test(safe) || safe.replace(/&(?:lt|gt|quot|#39|amp);/g, (c) => back[c]!) !== text;
  });
  expect(broken.slice(0, 5)).toEqual([]);
});
