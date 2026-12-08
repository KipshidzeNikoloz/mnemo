import { describe, expect, it } from "vitest";
import { applyMarkdownFormat } from "./MarkdownToolbar";

describe("applyMarkdownFormat", () => {
  it("inserts a placeholder and selects it when nothing is selected", () => {
    expect(applyMarkdownFormat("", 0, 0, "bold")).toEqual({
      text: "**bold text**",
      selectionStart: 2,
      selectionEnd: 11,
    });
  });

  it("wraps the current selection and keeps it selected", () => {
    expect(applyMarkdownFormat("hello world", 6, 11, "italic")).toEqual({
      text: "hello *world*",
      selectionStart: 7,
      selectionEnd: 12,
    });
  });

  it("builds a code block with the selection inside the fences", () => {
    expect(applyMarkdownFormat("x", 0, 1, "codeBlock")).toEqual({
      text: "```\nx\n```",
      selectionStart: 4,
      selectionEnd: 5,
    });
  });

  it("selects the URL of an inserted link", () => {
    const result = applyMarkdownFormat("docs", 0, 4, "link");
    expect(result.text).toBe("[docs](https://)");
    expect(result.text.slice(result.selectionStart, result.selectionEnd)).toBe("https://");
  });
  it("numbers each line of a selected block", () => {
    expect(applyMarkdownFormat("one\ntwo", 0, 7, "ordered")).toEqual({
      text: "1. one\n2. two",
      selectionStart: 0,
      selectionEnd: 13,
    });
  });

  it("prefixes the current line when there is no selection", () => {
    expect(applyMarkdownFormat("intro", 3, 3, "h2")).toEqual({
      text: "int## Headingro",
      selectionStart: 6,
      selectionEnd: 13,
    });
  });
});
