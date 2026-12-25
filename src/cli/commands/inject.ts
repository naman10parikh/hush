/**
 * `hush inject -- <cmd>` — run a child process with secrets injected via the
 * preference order (file-mount 0400/tmpfs > run-wrapper > env > committed .env
 * NEVER), per O-10/P-11. [JOB 9]
 *
 * B2 honest scope: hush has no live secret BACKEND wired yet (its broker is an
 * experiment, G-09) — so with no configured source there are no secrets to
 * inject. inject therefore RUNS the child (inheriting the caller's existing env,
 * the `run`-wrapper shape) and reports the injection order it WOULD use; it
 * never writes a committed .env and never expands the parent env with new
 * secrets. When a backend lands, the file-mount path slots in here.
 */
import type { Command } from "commander";
import { spawnSync } from "node:child_process";
import { constants } from "node:os";
import { run, type CommandResult } from "../io.js";
import { redact } from "../../lib/redact.js";
import { appendRun, COMMAND_JTBD, HUSH_MODEL } from "../../lib/runlog.js";

export interface InjectOpts {
  readonly json?: boolean;
}

const INJECTION_ORDER =
  "file-mount(0400/tmpfs) > run-wrapper(doppler/infisical/op/vault run) > env(dev-only) > committed .env (NEVER)";

/**
 * Run the child and return its exit code. A child that never started or was killed has no code of its own, so
 * use the shell's: 127 not found, 126 could not start, 128 + the signal number when killed. Never 0.
 */
function runChild(bin: string, args: readonly string[]): { exit: number; failure?: string } {
  const res = spawnSync(bin, args, { stdio: "inherit", env: process.env });
  if (typeof res.status === "number") return { exit: res.status };
  if (res.signal) {
    return { exit: 128 + constants.signals[res.signal], failure: `killed by ${res.signal}` };
  }
  const code = (res.error as NodeJS.ErrnoException | undefined)?.code ?? "unknown error";
  return { exit: code === "ENOENT" ? 127 : 126, failure: `could not start (${code})` };
}

export function injectHandler(cmd: readonly string[], _opts: InjectOpts): CommandResult {
  const started = Date.now();
  if (cmd.length === 0) {
    throw new Error("inject requires a command after `--`, e.g. `hush inject -- node app.js`");
  }
  const [bin, ...args] = cmd;

  // Run the child inheriting the caller's env (the run-wrapper shape). hush adds
  // NO new secret to the env and writes NO .env — that is the O-10 guarantee.
  const { exit: childExit, failure } = runChild(bin ?? "", args);

  appendRun({
    cmd: "inject",
    jtbd: COMMAND_JTBD.inject ?? 9,
    model: HUSH_MODEL,
    duration_ms: Date.now() - started,
    outcome: childExit === 0 ? "ok" : "error",
    findings_count: 0,
  });

  // The shell may have expanded a secret into an argument, so never echo the command raw (O-09).
  const ran = redact(cmd.join(" "));
  const json = {
    ran,
    childExit,
    ...(failure ? { failure } : {}),
    injection_order: INJECTION_ORDER,
    note: "no secret backend configured — child ran with the caller's env; no .env written, parent env not expanded (O-10/P-11)",
  };
  const text = `ran: ${ran} (exit ${childExit}${failure ? `, ${failure}` : ""})\ninjection order: ${INJECTION_ORDER}`;

  return { exitCode: childExit, json, text };
}

export function register(program: Command): void {
  program
    .command("inject")
    .description("run a command with the environment it already has (adds no secret yet)")
    .argument("<cmd...>", "the command to run after `--`")
    .option("--json", "machine-readable output")
    .action((cmd: string[], opts: InjectOpts) => run(() => injectHandler(cmd, opts), opts));
}
