/** Canonical display labels for the provider identifiers used by the API. */
export const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  openai_compatible: "OpenAI-compatible",
  anthropic: "Anthropic",
  openai_compatible_audio: "OpenAI-compatible audio",
  whisper_cpp: "whisper.cpp (native)",
};

/** Canonical display labels for the JSON-mode identifiers used by the API. */
export const JSON_MODE_LABELS: Readonly<Record<string, string>> = {
  auto: "Automatic",
  json_object: "JSON object",
  prompt_only: "Prompt only",
};

export function humanizeProvider(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function providerLabel(value: string | null | undefined): string {
  const key = value?.trim().toLowerCase() ?? "";
  if (!key) return "";
  return PROVIDER_LABELS[key] ?? humanizeProvider(key);
}

export function jsonModeLabel(value: string | null | undefined): string {
  const key = value?.trim().toLowerCase() ?? "";
  return JSON_MODE_LABELS[key] ?? key;
}
