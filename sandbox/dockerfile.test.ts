/** The image installs before it copies the source, so the install must not run `prepare` (tsc). */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));

it("does not run the project's scripts before the source is copied", () => {
  const beforeSource = readFileSync(join(HERE, "Dockerfile"), "utf8").split(/^COPY \. \.$/m)[0] ?? "";
  const installs = beforeSource
    .split("\n")
    .filter((line) => line.startsWith("RUN "))
    .flatMap((line) => line.split("||"))
    .filter((command) => command.includes("pnpm install"));
  expect(installs.length).toBeGreaterThan(0);
  for (const command of installs) expect(command).toContain("--ignore-scripts");
});
