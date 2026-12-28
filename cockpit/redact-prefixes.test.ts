/** The cockpit's own redactor must cover every prefix src/lib/redact.ts knows (O-09). */
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const SERVER = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "server.mjs")).href;

// Fake values, joined at run time so no key-shaped literal sits in the repository.
const BODY = "a1B2".repeat(10);
const FAKES = [
  "sk_live" + "_" + BODY,
  "rk_test" + "_" + BODY,
  "AI" + "za" + BODY.slice(0, 35),
  "github" + "_pat_" + BODY,
  "sk-" + "svcacct-" + BODY,
  "sk-" + "proj-ab_" + BODY,
  "AR" + "OA" + "A1B2".repeat(4),
];

/** Importing the server starts it, so it runs in a child, on any free port. */
function redactPayload(value: unknown): unknown {
  const code =
    `const m = await import(${JSON.stringify(SERVER)});` +
    `process.stdout.write("\\n" + JSON.stringify(m.redactPayload(${JSON.stringify(value)})));` +
    `process.exit(0);`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf8",
    env: { ...process.env, HUSH_COCKPIT_PORT: "0" },
  });
  return JSON.parse(out.trim().split("\n").pop() ?? "null");
}

it("masks every key format the shared redactor knows", () => {
  const got = redactPayload(FAKES.map((key) => ({ query: `is ${key} safe?` })));
  expect(got).toEqual(FAKES.map(() => ({ query: "is [REDACTED] safe?" })));
});

it("leaves ordinary words with sk- in them alone, as the shared redactor does", () => {
  const query = "risk-characterization and task-responsibilities";
  expect(redactPayload({ query })).toEqual({ query });
});
