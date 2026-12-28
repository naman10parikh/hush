/** Rules that hold for any input, each tried on 1,000 or more generated ones (one seed, so a failure repeats). */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, expect, it, vi } from "vitest";
import { doctor } from "./lib/doctor.js";
import { builtinScan } from "./scanners/builtin.js";

// The run log is a tracked file, so a test must not append to it.
vi.mock("./lib/runlog.js", () => ({ appendRun: vi.fn(), COMMAND_JTBD: {}, HUSH_MODEL: "test" }));

let seed = 20261227;
const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n; // a whole number under n
const pick = <T>(from: readonly T[]): T => from[rnd(from.length)] as T;
const list = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));
const POOL = list(9000, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[rnd(64)]).join("");
/** n random characters, without the ones a format does not use. */
const word = (n: number, unused: RegExp): string => POOL.slice(rnd(8000)).slice(0, 500).replace(unused, "").slice(0, n);
/** A fake key in a provider's shape, joined at run time so no key-shaped literal sits in this file. */
const newKey = (): string => {
  const [head, kind, n, unused] = pick([
    ["sk", "-ant-api03-", 95, / /], ["sk", "-proj-", 120, / /], ["sk", "-", 48, /[-_]/g], ["AK", "IA", 16, /[^A-Z\d]/g],
    ["gh", "p_", 36, /[-_]/g], ["github", "_pat_", 82, /[-_]/g], ["xo", "xb-", 50, /[-_]/g], ["AI", "za", 35, / /],
    ["sk", "_live_", 24, /[-_]/g], ["ey", `J${POOL.slice(0, 30)}.${POOL.slice(30, 99)}.`, 43, / /],
  ] as const);
  return head + kind + word(n, unused);
};
const NOISE = [" ", "\n", "\r\n", "\t", "+", "++", "+++ b/x", "--- a/x", "-", "--", "@@ ", "#", "'", '"', "\\", "{", "=",
  "KEY=", "?k=", "%00", "ключ", "鍵", "é", "🔑", "0", "-1", "1e999", "NaN", "null"];
/** A key glued to other text, sometimes twice, sometimes in a very long line. `tag` comes right after the key. */
const around = (key: string, tag = ""): string => {
  const [before, after] = list(2, () => list(rnd(5), () => pick(NOISE)).join(""));
  return `${before}${key}${tag}${after}${pick(["", "", key])}`.padEnd(rnd(12) ? 0 : 5000, " long");
};
// A git hook exports GIT_DIR and friends. Left set, the throwaway repository below would be the caller's real one.
for (const name of Object.keys(process.env)) if (name.startsWith("GIT_")) delete process.env[name];
const dir = mkdtempSync(join(tmpdir(), "hush-rules-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const git = (args: string[], input = ""): string => execFileSync("git", args, { cwd: dir, input, encoding: "utf8" });
git(["init", "-q"]);

it("hush prints no key it was given (O-09), and answers each MCP line once", async () => {
  let printed = "";
  for (const out of [process.stdout, process.stderr]) {
    vi.spyOn(out, "write").mockImplementation((chunk) => (printed += String(chunk)) !== "");
  }
  // The CLI and the MCP server start on import, so give one a harmless command and the other a stream of our own.
  process.argv = ["node", "hush", "tool", "scanning"];
  const { buildProgram } = await import("./cli/index.js");
  const stdin = new PassThrough();
  Object.defineProperty(process, "stdin", { value: stdin });
  await import("./mcp/server.js");
  const programs = [[], ["--json"]].map((flag) => ({ flag, program: buildProgram() }));
  const commands = ["scan", "doctor", "advise", "remediate", "rotate-plan", "broker", "tool"];
  const broken: string[] = [];
  for (let id = 0; id < 1000; id++) {
    const key = newKey();
    const text = around(key);
    const { flag, program } = pick(programs);
    const typed = ["hush", ...pick([[pick(commands)], [pick(commands)], ["tool", "x"], []]), ...flag, text];
    printed = "";
    await program.parseAsync(["node", ...typed]).catch(() => undefined); // a usage error prints, then throws
    if (printed === "" || printed.includes(key)) broken.push(typed.join(" "));
    const value = pick<unknown>([text, text, text, [text], { text }, "", -1, 0.5, 1e21, null]);
    const args = { path: value, situation: value, finding: value, secretRef: value, secretName: value, job: value };
    const call = { name: `hush_${pick([...commands, text]).replace("rotate-plan", "rotate_plan")}`, arguments: args };
    const params = pick<unknown>([call, call, { uri: value }, value]);
    const json = JSON.stringify({ id, method: pick(["tools/call", "resources/read", text]), params });
    const line = pick([json, json, json, json.slice(0, 1 + rnd(json.length - 1)), "null", "12", `[${json}]`]);
    printed = "";
    await new Promise((done) => (stdin.write(`${line}\n`), setImmediate(done))).catch(() => undefined);
    if (!/^.+\n$/.test(printed) || printed.includes(key)) broken.push(line);
  }
  expect(broken.slice(0, 5)).toEqual([]);
});

it("a history scan finds a key that any commit added (S-02), a merge or a stash included", () => {
  const lines = list(1000, (i) => around(newKey(), `#${i}#`));
  // By parents: the first commit, a plain one, a merge, one with three as a stash has, and one that deletes the file.
  const commits = [[], [1], [1, 2], [1, 2, 3], [4]].map((parents, n) => {
    const text = lines.filter((_, i) => i % 5 === n).join("\n");
    const message = lines.filter((_, i) => n === 4 && i % 5 === n).join("\n"); // the last commit has its lines in its message
    const from = parents.map((p, i) => `${i ? "merge" : "from"} :${p}\n`).join("");
    const file = text && !message ? `M 100644 inline a.txt\ndata ${Buffer.byteLength(text)}\n${text}\n` : "deleteall\n";
    return `commit refs/heads/main\nmark :${n + 1}\ncommitter t <t@hush.local> 0 +0000\ndata ${Buffer.byteLength(message)}\n${message}\n${from}${file}`;
  });
  git(["fast-import", "--quiet"], commits.join(""));
  const found = new Set(builtinScan(dir, { history: true }).findings.map((f) => /#(\d+)#/.exec(f.redacted_snippet)?.[1]));
  expect(lines.filter((_, i) => !found.has(String(i))).slice(0, 5)).toEqual([]);
});

it("a scan finds a key in any file it calls read, whatever wrote the file and however large it is", () => {
  const ways: ((text: string) => Buffer)[] = [
    (text) => Buffer.from(text),
    (text) => Buffer.from(`\u{feff}${text}`),
    (text) => Buffer.from(`\u{feff}${text}`, "utf16le"), // Windows PowerShell
    (text) => Buffer.from(`\u{feff}${text}`, "utf16le").swap16(),
    (text) => Buffer.from(text, "utf16le"),
    (text) => Buffer.from(text, "latin1"),
  ];
  const files = join(dir, "files");
  mkdirSync(files);
  const wrote = list(1000, (i) => {
    const [way, long] = [rnd(ways.length), rnd(200) === 0];
    const filler = long ? "an ordinary line of a log\n".repeat(50_000) : "";
    writeFileSync(join(files, `${i}.txt`), ways[way]!(`${filler}${around(newKey())}\n`));
    return { i, way, long };
  });
  const { findings, unread } = builtinScan(files);
  const found = new Set(findings.map((f) => f.file));
  expect(wrote.filter(({ i }) => !found.has(`${i}.txt`)).slice(0, 5)).toEqual([]);
  expect(wrote.filter(({ long }) => long).length).toBeGreaterThan(2);
  expect(unread).toEqual([]);
  rmSync(files, { recursive: true });
});

it("a yes from doctor is true: git judges .gitignore, the generator knows the rest", () => {
  const safe = ["", "...", "changeme", ["sk", "ant", "your-api-key-here"].join("-"), ["xoxb", "your-bot-token"].join("-")];
  const other = (): string[] => list(rnd(3), () => pick([".env", "!.env", "  .env*", "\t.env", " !.env.example", ".env.*", "!.*",
    ".env* ", "#.env", "/.env", "!/.env", "**/.env*", "*", "!*.env", "*.example", ".e*", "", ".env/", "!.env?example",
    "!/**/.env", "\\.env.*", "![.]env", "*.py[cod]"]));
  const repos = list(340, (i) => {
    const keys = list(rnd(2), newKey);
    const rules = list(1 + rnd(3), () => list(1 + rnd(2), () => `age1${word(58, /[^a-z\d]/g)}`));
    const ignore = [...other(), ".env*", ...other(), "!.env.example", ...other()].join("\n");
    const example = [pick(safe), ...keys, pick(safe)].map((value, n) => `V_${n}=${value}`).join("\n");
    const sops = `creation_rules:\n${rules.map((rule) => `  - age: ${rule.join()}\n`).join("")}`;
    const repo = join(dir, String(i));
    mkdirSync(repo);
    const files = { ".gitignore": ignore, ".env.example": example, ".sops.yaml": sops };
    for (const [name, body] of Object.entries(files)) writeFileSync(join(repo, name), body);
    return { ignore, example, sops, says: doctor(repo), clean: !keys[0], twoEach: rules.every((rule) => rule[1]) };
  });
  const paths = repos.flatMap((_, i) => [`${i}/.env`, `${i}/.env.example`]).join("\n");
  const ignored = new Set(git(["-c", "core.excludesFile=", "check-ignore", "--no-index", "--stdin"], paths).split("\n"));
  const wrong = repos.flatMap(({ ignore, example, sops, says, clean, twoEach }, i) => [
    says.gitignore_ok && (!ignored.has(`${i}/.env`) || ignored.has(`${i}/.env.example`)) && ignore,
    says.env_example_schema_only && !clean && example,
    says.sops_breakglass && !twoEach && sops,
  ]);
  expect(wrong.filter(Boolean).slice(0, 5)).toEqual([]);
  expect(repos.some(({ says: s }) => s.gitignore_ok && s.env_example_schema_only && s.sops_breakglass)).toBe(true);
});
