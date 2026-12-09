import type { CSSProperties } from "react";

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function todayISO(): string {
  const now = new Date();
  return toISODate(now);
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseISODate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  }
  return new Date(value);
}

export function formatDate(value: string, withYear = false): string {
  const date = parseISODate(value);
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

export function formatEntryDate(value: string): string {
  return parseISODate(value).toLocaleDateString(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Numeric day/month/year for compact card metadata. */
export function formatNumericEntryDate(value: string): string {
  const date = parseISODate(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getFullYear()}`;
}

/** Local date and time for an ISO timestamp; invalid input reads "Unknown". */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function relativeTime(iso: string): string {
  const date = new Date(iso).getTime();
  if (Number.isNaN(date)) return "";
  const diff = Date.now() - date;
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d`;
  return parseISODate(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(new Date(iso).getFullYear() !== new Date().getFullYear()
      ? { year: "numeric" }
      : {}),
  });
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || Number.isNaN(seconds)) return "";
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function humanFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function addMonths(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1 + delta, 1, 12);
  return monthKey(date);
}

export function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(year, monthNumber - 1, 1, 12).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
}

export function monthDays(month: string): Array<string | null> {
  const [year, monthNumber] = month.split("-").map(Number);
  const first = new Date(year, monthNumber - 1, 1, 12);
  const total = new Date(year, monthNumber, 0, 12).getDate();
  const leading = (first.getDay() + 6) % 7; // Monday-first grid
  const cells: Array<string | null> = [];
  for (let i = 0; i < leading; i += 1) cells.push(null);
  for (let day = 1; day <= total; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

/**
 * Best-effort resolver used only to link `/date ...` tokens before the server
 * returns its canonical refs. Mirrors the documented grammar subset.
 */
export function resolveDateExpression(expression: string, now = new Date()): string | null {
  const cleaned = expression.trim().replace(/\s+/g, " ");
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(cleaned);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const lower = cleaned.toLowerCase();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (lower.startsWith("today")) return toISODate(date);
  if (lower.startsWith("tomorrow")) {
    date.setDate(date.getDate() + 1);
    return toISODate(date);
  }
  if (lower.startsWith("yesterday")) {
    date.setDate(date.getDate() - 1);
    return toISODate(date);
  }

  const weekday = /^(next|last)\s+([a-z]+)/.exec(lower);
  if (weekday) {
    const target = WEEKDAYS.indexOf(weekday[2]);
    if (target >= 0) {
      const direction = weekday[1] === "next" ? 1 : -1;
      let diff = (target - date.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      date.setDate(date.getDate() + direction * diff);
      return toISODate(date);
    }
  }
  return null;
}

export const TAG_COLORS = [
  "#0f766e",
  "#0d9488",
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#dc2626",
  "#ea580c",
  "#ca8a04",
  "#16a34a",
  "#475569",
];

/**
 * Neutral palette for tags with no custom color. Dark tokens keep the label
 * above 4.5:1 against the card surface.
 */
export const DEFAULT_TAG_TONE_CLASSES =
  "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200";

/** Custom colors stay inline; only an absent color uses the tokenized tone. */
export function hasCustomTagColor(color: string | null | undefined): boolean {
  return Boolean(color?.trim());
}

/**
 * Custom tag colors keep their tinted background and border in both themes.
 * The raw hue is too dim as dark-mode label text, so this neutral token
 * overrides tagStyle's inline color in dark mode; light mode keeps the hue.
 */
export const CUSTOM_TAG_DARK_TEXT_CLASS = "dark:!text-stone-100";

export function tagStyle(color: string | null | undefined): CSSProperties {
  const base = color || "#57534e";
  return {
    backgroundColor: `${base}1f`,
    color: base,
    borderColor: `${base}33`,
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Something went wrong";
}
