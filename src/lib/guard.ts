/**
 * guard.ts — input validation for secret names (brain P-18, browser-agent Rule 9
 * analog). A secret name that flows into a store/file path must not allow
 * traversal (`../../etc/passwd`). Used by `hush broker` and the MCP broker tool.
 */
import { resolve } from "node:path";
import { containsSecretByPrefix, redact } from "./redact.js";

const SAFE_NAME = /^[a-zA-Z0-9_-]+$/;

/**
 * Throw if `name` is not a safe secret name. Returns the name unchanged on
 * success so it can be used inline.
 */
export function safeSecretName(name: string): string {
  // A key pasted where its name belongs would come back inside the handle (O-09).
  if (containsSecretByPrefix(name)) {
    throw new Error("that looks like a secret value, not a secret name. Pass the name only (O-09)");
  }
  if (!SAFE_NAME.test(name)) {
    throw new Error(
      `invalid secret name "${redact(name)}" — must match /^[a-zA-Z0-9_-]+$/ (path-traversal guard, P-18)`,
    );
  }
  return name;
}

/**
 * Read a time to live such as "30s", "5m" or "1h" as milliseconds (5 minutes when none is given). Anything else throws:
 * a handle with another expiry than the one asked for would look right.
 */
export function parseTtlMs(ttl: unknown): number {
  if (ttl === undefined || ttl === null) return 5 * 60_000;
  const m = typeof ttl === "string" ? /^(\d+)\s*(s|m|h)$/.exec(ttl.trim()) : null;
  const ms = m ? Number(m[1]) * (m[2] === "s" ? 1000 : m[2] === "h" ? 3_600_000 : 60_000) : 0;
  // 8.64e15 is the last moment a Date can hold.
  if (ms <= 0 || Date.now() + ms > 8.64e15) {
    throw new Error(`invalid ttl ${redact(JSON.stringify(ttl))}. Use a whole number and a unit: 30s, 5m or 1h`);
  }
  return ms;
}

/**
 * Verify a resolved path stays inside `baseDir` (defense in depth on top of the
 * name check). Returns the resolved absolute path.
 */
export function resolveWithinBase(baseDir: string, name: string): string {
  safeSecretName(name);
  const base = resolve(baseDir);
  const full = resolve(base, name);
  if (!full.startsWith(base)) {
    throw new Error(`path "${name}" escapes the store directory (P-18)`);
  }
  return full;
}
