/**
 * Shared CLI output + exit-code plumbing for every `hush` subcommand.
 *
 * Contract (PLAN §4): every command supports `--json`; on findings/error the
 * process exits nonzero; success exits 0. Commands return a CommandResult and
 * this module renders it — keeping each command body free of stdout/exit logic.
 */

import { redactByPrefix } from "../lib/redact.js";

export interface CommandResult {
  /** 0 = success, 1 = findings (scan), >1 = error. */
  readonly exitCode: number;
  /** The machine-readable payload printed under `--json`. Never a secret value. */
  readonly json: unknown;
  /** The human-readable rendering printed without `--json`. */
  readonly text: string;
}

export interface GlobalOpts {
  readonly json?: boolean;
}

/**
 * Render a CommandResult to stdout and set the process exit code. This is the CLI's O-09 gate: a job, a path or a
 * file name can hold a key, so everything a command returns is masked here.
 */
export function emit(result: CommandResult, opts: GlobalOpts): void {
  if (opts.json) {
    const mask = (_key: string, value: unknown): unknown => (typeof value === "string" ? redactByPrefix(value) : value);
    process.stdout.write(JSON.stringify(result.json, mask) + "\n");
  } else {
    process.stdout.write(redactByPrefix(result.text) + "\n");
  }
  process.exitCode = result.exitCode;
}

/** Wrap a command handler so any thrown error becomes a clean nonzero exit. */
export async function run(
  fn: () => Promise<CommandResult> | CommandResult,
  opts: GlobalOpts,
): Promise<void> {
  try {
    const result = await fn();
    emit(result, opts);
  } catch (err) {
    const message = redactByPrefix(err instanceof Error ? err.message : String(err));
    if (opts.json) {
      process.stdout.write(
        JSON.stringify({ error: message, exitCode: 2 }) + "\n",
      );
    } else {
      process.stderr.write(`[hush] error: ${message}\n`);
    }
    process.exitCode = 2;
  }
}
