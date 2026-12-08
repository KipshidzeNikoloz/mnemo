export type ProviderKind = "text" | "audio";

export interface ProviderOption {
  value: string;
  label: string;
}

export interface ProviderPreset {
  label: string;
  provider: string;
  base: string;
}

export interface ProviderForm {
  provider: string;
  base_url: string;
  api_key: string;
  model: string;
  headers: string;
  json_mode?: string;
  language?: string;
}

interface KindPresets {
  title: string;
  blurb: string;
  providers: ProviderOption[];
  presets: ProviderPreset[];
  basePlaceholder: string;
  modelPlaceholder: string;
  keyPlaceholder: string;
  savedKeyPlaceholder: string;
  headersPlaceholder: string;
  jsonModes?: ProviderOption[];
  languagePlaceholder?: string;
}

const HOST = "http://host.docker.internal";

export const AI_PRESETS: Record<ProviderKind, KindPresets> = {
  text: {
    title: "Text AI",
    blurb: "Titles, summaries, tags and review suggestions.",
    providers: [
      { value: "openai_compatible", label: "OpenAI-compatible" },
      { value: "anthropic", label: "Anthropic" },
    ],
    presets: [
      { label: "llama.cpp", provider: "openai_compatible", base: `${HOST}:8080/v1` },
      { label: "Ollama", provider: "openai_compatible", base: `${HOST}:11434/v1` },
      { label: "OpenAI", provider: "openai_compatible", base: "https://api.openai.com/v1" },
      {
        label: "OpenRouter",
        provider: "openai_compatible",
        base: "https://openrouter.ai/api/v1",
      },
      { label: "Anthropic", provider: "anthropic", base: "https://api.anthropic.com" },
    ],
    basePlaceholder: `${HOST}:11434/v1`,
    modelPlaceholder: "llama3.1:8b",
    keyPlaceholder: "Leave blank for local models",
    savedKeyPlaceholder: "Saved key — leave blank to keep",
    headersPlaceholder: '{"HTTP-Referer": "https://example.com"}',
    jsonModes: [
      { value: "auto", label: "Auto (provider decides)" },
      { value: "json_object", label: "JSON object mode" },
      { value: "prompt_only", label: "Prompt only" },
    ],
  },
  audio: {
    title: "Audio AI",
    blurb: "Voice-note transcription. Independent of the text provider.",
    providers: [
      { value: "openai_compatible_audio", label: "OpenAI-compatible audio" },
      { value: "whisper_cpp", label: "whisper.cpp native" },
    ],
    presets: [
      { label: "audio.cpp", provider: "openai_compatible_audio", base: `${HOST}:8080/v1` },
      {
        label: "faster-whisper",
        provider: "openai_compatible_audio",
        base: `${HOST}:8000/v1`,
      },
      { label: "whisper.cpp", provider: "whisper_cpp", base: `${HOST}:8081` },
      {
        label: "OpenAI",
        provider: "openai_compatible_audio",
        base: "https://api.openai.com/v1",
      },
      {
        label: "Groq",
        provider: "openai_compatible_audio",
        base: "https://api.groq.com/openai/v1",
      },
    ],
    basePlaceholder: `${HOST}:8000/v1`,
    modelPlaceholder: "whisper-1",
    keyPlaceholder: "Optional",
    savedKeyPlaceholder: "Saved key — leave blank to keep",
    headersPlaceholder: "{}",
    languagePlaceholder: "en (optional)",
  },
};

export const REVIEW_MODES: ProviderOption[] = [
  { value: "review_required", label: "Review before applying" },
  { value: "auto_apply", label: "Apply automatically" },
];

export const DISPLAY_LABELS = [
  ...AI_PRESETS.text.providers,
  ...AI_PRESETS.audio.providers,
  ...(AI_PRESETS.text.jsonModes ?? []).filter(({ value }) => value !== "auto"),
].sort((a, b) => b.value.length - a.value.length);

export function providerOptions(
  options: ProviderOption[],
  current: string,
  humanize: (value: string) => string,
): ProviderOption[] {
  if (!current || options.some((option) => option.value === current)) return options;
  return [...options, { value: current, label: humanize(current) }];
}
