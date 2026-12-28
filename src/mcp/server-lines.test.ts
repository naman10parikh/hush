/** One bad line must not stop the MCP server, and an error it sends back must not quote a key (O-09). */
import { PassThrough } from "node:stream";
import { beforeAll, expect, it, vi } from "vitest";

const stdin = new PassThrough();
let printed = "";

beforeAll(async () => {
  // The server starts on import and reads stdin, so give it a stream of our own.
  Object.defineProperty(process, "stdin", { value: stdin });
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => (printed += String(chunk)) !== "");
  await import("./server.js");
});

async function send(line: string): Promise<string> {
  printed = "";
  stdin.write(`${line}\n`);
  await new Promise(setImmediate);
  return printed;
}

it("answers a line that is JSON but no request, and goes on", async () => {
  expect(await send("null")).toContain('"code":-32600');
  expect(await send('[{"id":1,"method":"tools/list"}]')).toContain('"code":-32600');
  expect(await send('{"id":2,"method":"tools/list"}')).toContain("hush_broker");
});

it("answers a request whose text holds a line separator, as it is", async () => {
  const method = ["one", "two"].join(String.fromCharCode(0x2028, 0x2029));
  expect(await send(JSON.stringify({ id: 4, method }))).toContain('"id":4');
});

it("masks a key in the name of an unknown resource or method", async () => {
  // Fake, built from parts so no key-shaped literal sits in the source.
  const key = ["sk", "ant", "Zq9".repeat(8)].join("-");
  for (const request of [{ method: "resources/read", params: { uri: `hush://store/${key}` } }, { method: key }]) {
    const answer = await send(JSON.stringify({ id: 3, ...request }));
    expect(answer).toContain("[REDACTED:anthropic-api-key]");
    expect(answer).not.toContain(key);
  }
});

// Last: it ends the input.
it("leaves only once the last answer is sent", async () => {
  const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
  let sent: unknown;
  vi.mocked(process.stdout.write).mockImplementation((_chunk: unknown, callback?: unknown) => {
    sent = callback;
    return true;
  });
  stdin.end('{"id":5,"method":"tools/list"}');
  await vi.waitFor(() => expect(sent).toBeTypeOf("function"));
  expect(exit).not.toHaveBeenCalled();
  (sent as () => void)();
  expect(exit).toHaveBeenCalledWith(0);
});
