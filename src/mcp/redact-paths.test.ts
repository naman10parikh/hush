/** The redact gate must leave handles and file paths readable, and still mask a secret inside one. */
import { expect, it } from "vitest";
import { callTool, redactResult } from "./tools.js";

it("returns the whole broker handle for an ordinary secret name", () => {
  const { content } = callTool("hush_broker", { secretName: "GITHUB_DEPLOY_KEY_PROD" });
  expect(redactResult(content)).toMatchObject({ handle: "hush://store/GITHUB_DEPLOY_KEY_PROD" });
});

it("keeps the path of a finding, so the file can be fixed", () => {
  const file = "packages/dashboard/src/OAuthCallbackHandler.ts";
  expect(redactResult({ findings: [{ file }] })).toEqual({ findings: [{ file }] });
});

it("still masks a secret used as a name or a path segment", () => {
  const key = "ghp_" + "0123456789abcdef".repeat(2);
  const random = "q7Zx2Lm9Vb4" + "Kt8Rw3Yp6Nc1";
  const out = JSON.stringify(
    redactResult([{ handle: `hush://store/${key}` }, { file: `keys/${key}/a.txt` }, { file: `keys/${random}` }]),
  );
  expect(out).not.toContain(key);
  expect(out).not.toContain(random);
});
