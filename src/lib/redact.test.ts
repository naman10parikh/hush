import { describe, it, expect } from "vitest";
import {
  redact,
  redactByPrefix,
  containsSecret,
  stripUrlQuery,
  sanitize,
  shannonEntropy,
} from "./redact.js";

describe("redact", () => {
  it("masks an Anthropic key, leaving no raw value (O-09)", () => {
    const out = redact("ANTHROPIC_API_KEY=sk-ant-DUMMYDUMMYDUMMYDUMMY00");
    expect(out).not.toMatch(/sk-ant-[A-Za-z]/);
    expect(out).toContain("[REDACTED:anthropic-api-key]");
  });

  it("masks AWS, GitHub, and Stripe keys", () => {
    expect(redact("AKIAIOSFODNN7EXAMPLE")).toContain("[REDACTED:aws-access-key-id]");
    expect(redact("ghp_0123456789abcdef0123456789")).toContain("[REDACTED:github-pat]");
    // Obviously fake (DUMMY marker), still Stripe-shaped so the stripe-secret-key rule is exercised.
    expect(redact("sk_live_DUMMY0123456789DUMMY")).toContain("[REDACTED:stripe-secret-key]");
  });

  it("does not redact ordinary text", () => {
    expect(redact("password = \"password\"")).toBe("password = \"password\"");
  });
});

describe("known key formats", () => {
  it("leaves ordinary words with sk- in them alone, and still masks a key glued to a word", () => {
    const words = "risk-characterization, task-responsibilities and disk-virtualizationlayer";
    expect(redactByPrefix(words)).toBe(words);
    const body = "Ab3dE5gH7jK9mN1pQ3";
    expect(redactByPrefix(`ask-${body} task-${body.toLowerCase()} ${["sk", "abcdefghijklmnopqrst"].join("-")}`)).toBe(
      "a[REDACTED:openai-api-key] ta[REDACTED:openai-api-key] [REDACTED:openai-api-key]",
    );
  });

  it("masks a token right after other eyJ text", () => {
    const token = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0In0", "c2lnbmF0dXJlLWJ5dGVz"].join(".");
    expect(redactByPrefix(`Bearer%20${token}`)).toBe("Bearer%20[REDACTED:jwt]");
    expect(redactByPrefix(`eyJ.eyJeyJ ${"eyJ".repeat(500)}${token}`)).toBe("eyJ.eyJeyJ [REDACTED:jwt]");
  });

  it.each(["eyJ", "eyJabc_", ["sk", "proj", ""].join("-")])("reads a long text of %s quickly", (part) => {
    const text = part.repeat(Math.ceil(300_000 / part.length));
    const started = performance.now();
    expect(redactByPrefix(text)).toBe(text);
    expect(performance.now() - started).toBeLessThan(5000); // it took a minute or more
  });
});

describe("containsSecret", () => {
  it("is true for a secret-shaped string", () => {
    expect(containsSecret("sk-ant-DUMMYDUMMYDUMMYDUMMY00")).toBe(true);
  });
  it("is false for a low-entropy literal (S-12 no-FP)", () => {
    expect(containsSecret('password = "password"')).toBe(false);
  });
});

describe("stripUrlQuery (P-17)", () => {
  it("drops the query string, keeping origin+pathname", () => {
    const out = stripUrlQuery("see https://example.com/cb?code=secret123&state=x now");
    expect(out).toContain("https://example.com/cb");
    expect(out).not.toContain("code=secret123");
  });
});

describe("sanitize", () => {
  it("strips URL queries AND redacts secrets in one pass", () => {
    const out = sanitize("token sk-ant-DUMMYDUMMYDUMMYDUMMY00 at https://x.io/p?t=abc");
    expect(out).not.toMatch(/sk-ant-[A-Za-z]/);
    expect(out).not.toContain("t=abc");
  });
});

describe("shannonEntropy", () => {
  it("is 0 for a single repeated char and higher for mixed", () => {
    expect(shannonEntropy("aaaa")).toBe(0);
    expect(shannonEntropy("ab")).toBeGreaterThan(0);
  });
});
