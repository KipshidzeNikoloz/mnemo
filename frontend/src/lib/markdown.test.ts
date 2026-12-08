import { describe, expect, it } from "vitest";
import { truncateBody } from "./markdown";

describe("truncateBody", () => {
  it("leaves short bodies untouched", () => {
    expect(truncateBody("short note", 40)).toBe("short note");
  });

  it("does not cut through a note reference", () => {
    const result = truncateBody("hello [[note:abc123]] world", 8);
    expect(result).toBe("hello…");
  });

  it("keeps a note reference that fits before the cut", () => {
    const body = "[[note:abc123]] plus a long tail of text";
    const result = truncateBody(body, 20);
    expect(result).toContain("[[note:abc123]]");
    expect(result.endsWith("…")).toBe(true);
  });

  it("steps out of a partially written inline link", () => {
    expect(truncateBody("Intro [docs](https://example.com) tail", 10)).toBe("Intro…");
  });

  it("prefers the last complete line over a mid-sentence cut", () => {
    const result = truncateBody("first line\nsecond line\nthird line", 20);
    expect(result.startsWith("first line\n")).toBe(true);
    expect(result).not.toContain("third");
    expect(result.endsWith("…")).toBe(true);
  });
});
