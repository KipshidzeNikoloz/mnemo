import { describe, expect, it } from "vitest";
import {
  addMonths,
  cn,
  errorMessage,
  formatDateTime,
  formatDuration,
  humanFileSize,
  monthDays,
  monthKey,
  parseISODate,
  toISODate,
} from "./utils";

describe("date helpers", () => {
  it("formats known timestamps and reports invalid ones as Unknown", () => {
    expect(formatDateTime("not-a-date")).toBe("Unknown");
    expect(formatDateTime("2024-03-05T10:30:00")).toContain("2024");
  });

  it("parses ISO dates at local noon and writes them back unchanged", () => {
    expect(toISODate(new Date(2024, 1, 3, 12))).toBe("2024-02-03");
    expect(toISODate(parseISODate("2024-02-03T23:59:00Z"))).toBe("2024-02-03");
  });

  it("steps months and builds Monday-first calendar grids", () => {
    expect(monthKey(new Date(2024, 0, 15, 12))).toBe("2024-01");
    expect(addMonths("2024-01", 1)).toBe("2024-02");
    expect(addMonths("2024-01", -1)).toBe("2023-12");
    const days = monthDays("2024-02");
    expect(days).toContain("2024-02-29");
    expect(days.length % 7).toBe(0);
    expect(days.filter(Boolean).length).toBe(29);
  });
});

describe("size and duration formatting", () => {
  it("renders byte sizes with the right unit", () => {
    expect(humanFileSize(0)).toBe("0 B");
    expect(humanFileSize(-10)).toBe("0 B");
    expect(humanFileSize(Number.NaN)).toBe("0 B");
    expect(humanFileSize(512)).toBe("512 B");
    expect(humanFileSize(1536)).toBe("1.5 KB");
    expect(humanFileSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });

  it("renders durations as minutes and padded seconds", () => {
    expect(formatDuration(null)).toBe("");
    expect(formatDuration(Number.NaN)).toBe("");
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(-3)).toBe("0:00");
  });
});

describe("small shared helpers", () => {
  it("joins only truthy class names", () => {
    expect(cn("a", false, null, undefined, "b")).toBe("a b");
  });

  it("normalises error values into readable messages", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("nope")).toBe("nope");
    expect(errorMessage(42)).toBe("Something went wrong");
  });
});
