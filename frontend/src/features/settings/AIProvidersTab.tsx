import { useEffect, useState } from "react";
import {
  AudioLines,
  Check,
  Cpu,
  Download,
  FlaskConical,
  Save,
  Sparkles,
  Wand2,
} from "lucide-react";
import {
  useAISettings,
  useFetchAIModels,
  useTestAIProvider,
  useUpdateAISettings,
} from "../../api/queries";
import type { AITestResponse } from "../../api/types";
import { ErrorBanner, PageLoader, Spinner } from "../../components/ui/Feedback";
import { cn, errorMessage } from "../../lib/utils";

const TEXT_PROVIDERS = [
  { value: "openai_compatible", label: "OpenAI-compatible" },
  { value: "anthropic", label: "Anthropic" },
];

const TEXT_PRESETS = [
  { label: "llama.cpp", provider: "openai_compatible", base: "http://host.docker.internal:8080/v1" },
  { label: "Ollama", provider: "openai_compatible", base: "http://host.docker.internal:11434/v1" },
  { label: "OpenAI", provider: "openai_compatible", base: "https://api.openai.com/v1" },
  {
    label: "OpenRouter",
    provider: "openai_compatible",
    base: "https://openrouter.ai/api/v1",
  },
  { label: "Anthropic", provider: "anthropic", base: "https://api.anthropic.com" },
];

const AUDIO_PROVIDERS = [
  { value: "openai_compatible_audio", label: "OpenAI-compatible audio" },
  { value: "whisper_cpp", label: "whisper.cpp native" },
];

const AUDIO_PRESETS = [
  {
    label: "audio.cpp",
    provider: "openai_compatible_audio",
    base: "http://host.docker.internal:8080/v1",
  },
  {
    label: "faster-whisper",
    provider: "openai_compatible_audio",
    base: "http://host.docker.internal:8000/v1",
  },
  {
    label: "whisper.cpp",
    provider: "whisper_cpp",
    base: "http://host.docker.internal:8081",
  },
  { label: "OpenAI", provider: "openai_compatible_audio", base: "https://api.openai.com/v1" },
  {
    label: "Groq",
    provider: "openai_compatible_audio",
    base: "https://api.groq.com/openai/v1",
  },
];

const REVIEW_MODES = [
  { value: "review_required", label: "Review before applying" },
  { value: "auto_apply", label: "Apply automatically" },
];

const JSON_MODES = [
  { value: "auto", label: "Auto (provider decides)" },
  { value: "json_object", label: "JSON object mode" },
  { value: "prompt_only", label: "Prompt only" },
];

const DISPLAY_LABELS = [...TEXT_PROVIDERS, ...AUDIO_PROVIDERS, ...JSON_MODES]
  .filter(({ value }) => value !== "auto")
  .sort((a, b) => b.value.length - a.value.length);

type ProviderOption = { value: string; label: string };

function humanizeProvider(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function providerOptions(options: ProviderOption[], current: string): ProviderOption[] {
  if (!current || options.some((option) => option.value === current)) return options;
  return [...options, { value: current, label: humanizeProvider(current) }];
}

function draftApiKey(value: string, clear: boolean): string | null {
  if (clear) return "";
  return value.trim() || null;
}

function sanitizeDiagnostic(detail: string | null): string | null {
  if (!detail) return null;
  const raw = detail.split(/\r?\n/)[0]?.trim() ?? "";
  if (!raw) return null;
  if (/^[\[{<]/.test(raw) || /<\w+[^>]*>/.test(raw)) {
    return "The provider returned an unexpected response.";
  }
  let cleaned = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  for (const { value, label } of DISPLAY_LABELS) {
    cleaned = cleaned.split(value).join(label);
  }
  return cleaned.length > 180 ? `${cleaned.slice(0, 177)}…` : cleaned;
}

interface TextForm {
  provider: string;
  base_url: string;
  api_key: string;
  model: string;
  json_mode: string;
  headers: string;
}

interface AudioForm {
  provider: string;
  base_url: string;
  api_key: string;
  model: string;
  language: string;
  headers: string;
}

interface AutomationForm {
  auto_transcribe: boolean;
  auto_title: boolean;
  auto_summary: boolean;
  auto_tags: boolean;
  review_mode: string;
}

const EMPTY_TEXT: TextForm = {
  provider: "openai_compatible",
  base_url: "",
  api_key: "",
  model: "",
  json_mode: "auto",
  headers: "{}",
};

const EMPTY_AUDIO: AudioForm = {
  provider: "openai_compatible_audio",
  base_url: "",
  api_key: "",
  model: "",
  language: "",
  headers: "{}",
};

const EMPTY_AUTOMATION: AutomationForm = {
  auto_transcribe: false,
  auto_title: true,
  auto_summary: true,
  auto_tags: true,
  review_mode: "review_required",
};

function parseHeaders(raw: string): Record<string, string> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  const parsed: unknown = JSON.parse(trimmed);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Custom headers must be a JSON object.");
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "string") {
      throw new Error("Custom header values must be strings.");
    }
    result[key] = value;
  }
  return result;
}

function EndpointSecurityHint() {
  return (
    <span className="mt-1 block text-[11px] leading-relaxed text-stone-400 dark:text-stone-500">
      Private, loopback and self-hosted endpoints are blocked unless their host name, IP or CIDR
      block is listed in <code className="font-mono">AI_ALLOWED_HOSTS</code>. Add e.g.{" "}
      <code className="font-mono">host.docker.internal</code> or{" "}
      <code className="font-mono">192.168.1.0/24</code>, then restart the app. Remote endpoints
      should use HTTPS; keys are stored encrypted and only sent to the configured host.
    </span>
  );
}

export function AIProvidersTab() {
  const { data, isLoading } = useAISettings();
  const update = useUpdateAISettings();
  const test = useTestAIProvider();
  const textModelsMutation = useFetchAIModels();
  const audioModelsMutation = useFetchAIModels();

  const [text, setText] = useState<TextForm>(EMPTY_TEXT);
  const [audio, setAudio] = useState<AudioForm>(EMPTY_AUDIO);
  const [automation, setAutomation] = useState<AutomationForm>(EMPTY_AUTOMATION);
  const [textModels, setTextModels] = useState<string[]>([]);
  const [audioModels, setAudioModels] = useState<string[]>([]);
  const [textKeySaved, setTextKeySaved] = useState(false);
  const [audioKeySaved, setAudioKeySaved] = useState(false);
  const [clearTextKey, setClearTextKey] = useState(false);
  const [clearAudioKey, setClearAudioKey] = useState(false);
  const [textTest, setTextTest] = useState<AITestResponse | null>(null);
  const [audioTest, setAudioTest] = useState<AITestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setText({
      provider: data.text_provider || "openai_compatible",
      base_url: data.text_base_url,
      api_key: "",
      model: data.text_model,
      json_mode: data.text_json_mode || "auto",
      headers: JSON.stringify(data.text_custom_headers ?? {}, null, 2),
    });
    setAudio({
      provider: data.audio_provider || "openai_compatible_audio",
      base_url: data.audio_base_url,
      api_key: "",
      model: data.audio_model,
      language: data.audio_language,
      headers: JSON.stringify(data.audio_custom_headers ?? {}, null, 2),
    });
    setTextKeySaved(Boolean(data.text_api_key));
    setAudioKeySaved(Boolean(data.audio_api_key));
    setClearTextKey(false);
    setClearAudioKey(false);
    setAutomation({
      auto_transcribe: data.auto_transcribe,
      auto_title: data.auto_title,
      auto_summary: data.auto_summary,
      auto_tags: data.auto_tags,
      review_mode: data.review_mode || "review_required",
    });
  }, [data]);

  if (isLoading) return <PageLoader label="Loading AI settings" />;

  const flashSaved = (label: string) => {
    setSaved(label);
    window.setTimeout(() => setSaved(null), 2500);
  };

  const saveText = () => {
    setError(null);
    try {
      const headers = parseHeaders(text.headers);
      const apiKey = text.api_key.trim();
      update.mutate(
        {
          text_provider: text.provider,
          text_base_url: text.base_url.trim(),
          text_model: text.model.trim(),
          text_json_mode: text.json_mode,
          text_custom_headers: headers,
          ...(clearTextKey || apiKey ? { text_api_key: clearTextKey ? "" : apiKey } : {}),
        },
        {
          onSuccess: () => flashSaved("Text provider saved"),
          onError: (err) => setError(errorMessage(err)),
        },
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const saveAudio = () => {
    setError(null);
    try {
      const headers = parseHeaders(audio.headers);
      const apiKey = audio.api_key.trim();
      update.mutate(
        {
          audio_provider: audio.provider,
          audio_base_url: audio.base_url.trim(),
          audio_model: audio.model.trim(),
          audio_language: audio.language.trim(),
          audio_custom_headers: headers,
          ...(clearAudioKey || apiKey ? { audio_api_key: clearAudioKey ? "" : apiKey } : {}),
        },
        {
          onSuccess: () => flashSaved("Audio provider saved"),
          onError: (err) => setError(errorMessage(err)),
        },
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const saveAutomation = () => {
    setError(null);
    update.mutate(automation, {
      onSuccess: () => flashSaved("Automation saved"),
      onError: (err) => setError(errorMessage(err)),
    });
  };

  const testProvider = (kind: "text" | "audio") => {
    setError(null);
    try {
      if (kind === "text") {
        setTextTest(null);
        test.mutate(
          {
            kind,
            provider: text.provider,
            base_url: text.base_url.trim(),
            api_key: draftApiKey(text.api_key, clearTextKey),
            model: text.model.trim(),
            json_mode: text.json_mode,
            custom_headers: parseHeaders(text.headers),
          },
          {
            onSuccess: setTextTest,
            onError: (err) => setError(`Text connection test failed: ${errorMessage(err)}`),
          },
        );
      } else {
        setAudioTest(null);
        test.mutate(
          {
            kind,
            provider: audio.provider,
            base_url: audio.base_url.trim(),
            api_key: draftApiKey(audio.api_key, clearAudioKey),
            model: audio.model.trim(),
            language: audio.language.trim(),
            custom_headers: parseHeaders(audio.headers),
          },
          {
            onSuccess: setAudioTest,
            onError: (err) => setError(`Audio connection test failed: ${errorMessage(err)}`),
          },
        );
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const fetchModels = (kind: "text" | "audio") => {
    setError(null);
    try {
      if (kind === "text") {
        textModelsMutation.mutate(
          {
            kind,
            provider: text.provider,
            base_url: text.base_url.trim(),
            api_key: draftApiKey(text.api_key, clearTextKey),
            custom_headers: parseHeaders(text.headers),
          },
          {
            onSuccess: (result) => {
              setTextModels(result.models);
              if (!result.models.length) {
                setError(
                  "No text models were reported. Check the endpoint and API key, or type a model name manually.",
                );
              }
              if (result.models[0]) {
                setText((current) =>
                  current.model ? current : { ...current, model: result.models[0] },
                );
              }
            },
            onError: (err) =>
              setError(`Could not fetch text models: ${errorMessage(err)}`),
          },
        );
      } else {
        audioModelsMutation.mutate(
          {
            kind,
            provider: audio.provider,
            base_url: audio.base_url.trim(),
            api_key: draftApiKey(audio.api_key, clearAudioKey),
            custom_headers: parseHeaders(audio.headers),
          },
          {
            onSuccess: (result) => {
              setAudioModels(result.models);
              if (!result.models.length) {
                setError(
                  "No audio models were reported. Check the endpoint and API key, or type a model name manually.",
                );
              }
              if (result.models[0]) {
                setAudio((current) =>
                  current.model ? current : { ...current, model: result.models[0] },
                );
              }
            },
            onError: (err) =>
              setError(`Could not fetch audio models: ${errorMessage(err)}`),
          },
        );
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <ErrorBanner message={error} />
      {saved ? (
        <div className="flex items-center gap-1.5 rounded-xl bg-teal-50 px-3 py-2 text-xs font-medium text-teal-800 dark:bg-teal-900/30 dark:text-teal-300">
          <Check className="h-3.5 w-3.5" /> {saved}
        </div>
      ) : null}

      <section className="card p-4">
        <div className="flex items-center gap-2">
          <span className="rounded-xl bg-teal-50 p-2 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300">
            <Cpu className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">Text AI</h2>
            <p className="text-[11px] text-stone-400">
              Titles, summaries, tags and review suggestions.
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {TEXT_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="chip border border-stone-200 bg-white text-stone-500 hover:border-teal-300 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
              onClick={() =>
                setText((current) => ({
                  ...current,
                  provider: preset.provider,
                  base_url: preset.base,
                }))
              }
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Provider</span>
            <select
              value={text.provider}
              onChange={(event) => setText((current) => ({ ...current, provider: event.target.value }))}
              className="input"
            >
              {providerOptions(TEXT_PROVIDERS, text.provider).map((provider) => (
                <option key={provider.value} value={provider.value}>
                  {provider.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Base URL</span>
            <input
              value={text.base_url}
              onChange={(event) => setText((current) => ({ ...current, base_url: event.target.value }))}
              className="input font-mono text-xs"
              placeholder="http://host.docker.internal:11434/v1"
            />
            <EndpointSecurityHint />
          </label>
          <div>
            <label className="block">
              <span className="label">API key</span>
              <input
                type="password"
                value={text.api_key}
                onChange={(event) => {
                  setText((current) => ({ ...current, api_key: event.target.value }));
                  setClearTextKey(false);
                }}
                className="input font-mono text-xs"
                placeholder={textKeySaved ? "Saved key — leave blank to keep" : "Leave blank for local models"}
                autoComplete="off"
              />
            </label>
            {textKeySaved ? (
              <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-400 dark:text-stone-500">
                <span>
                  {clearTextKey
                    ? "The saved key will be removed when you save."
                    : "A key is stored for this endpoint. It is never shown again."}
                </span>
                <button
                  type="button"
                  className="underline decoration-dotted hover:text-stone-600 dark:hover:text-stone-300"
                  onClick={() => {
                    setClearTextKey((value) => !value);
                    setText((current) => ({ ...current, api_key: "" }));
                  }}
                >
                  {clearTextKey ? "Keep saved key" : "Remove saved key"}
                </button>
              </span>
            ) : null}
          </div>
          <div>
            <span className="label">Model</span>
            <div className="flex gap-1.5">
              <input
                value={text.model}
                onChange={(event) => setText((current) => ({ ...current, model: event.target.value }))}
                className="input font-mono text-xs"
                placeholder="llama3.1:8b"
                list="text-models"
              />
              <datalist id="text-models">
                {textModels.map((model) => (
                  <option key={model} value={model} />
                ))}
              </datalist>
              <button
                type="button"
                className="btn-secondary shrink-0 px-2.5 py-1.5"
                onClick={() => fetchModels("text")}
                disabled={textModelsMutation.isPending}
                title="Fetch available models"
                aria-label="Fetch text models"
              >
                {textModelsMutation.isPending ? (
                  <Spinner className="h-4 w-4" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-stone-400 dark:text-stone-500">
              Pick a suggestion or type any model ID.
            </p>
          </div>
          <label>
            <span className="label">JSON mode</span>
            <select
              value={text.json_mode}
              onChange={(event) =>
                setText((current) => ({ ...current, json_mode: event.target.value }))
              }
              className="input"
            >
              {JSON_MODES.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Custom headers (JSON)</span>
            <textarea
              value={text.headers}
              onChange={(event) => setText((current) => ({ ...current, headers: event.target.value }))}
              rows={3}
              className="input resize-y font-mono text-xs"
              spellCheck={false}
              placeholder='{"HTTP-Referer": "https://example.com"}'
            />
            <p className="mt-1 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
              Values are encrypted server-side and displayed masked on reload. Leave masked
              placeholders unchanged — they are not saved as new secrets.
            </p>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" onClick={saveText} disabled={update.isPending}>
            <Save className="h-4 w-4" /> Save text settings
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => testProvider("text")}
            disabled={test.isPending}
          >
            <FlaskConical className="h-4 w-4" /> Test connection
          </button>
          <TestResult result={textTest} />
        </div>
      </section>

      <section className="card p-4">
        <div className="flex items-center gap-2">
          <span className="rounded-xl bg-sky-50 p-2 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
            <AudioLines className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">Audio AI</h2>
            <p className="text-[11px] text-stone-400">
              Voice-note transcription. Independent of the text provider.
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {AUDIO_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="chip border border-stone-200 bg-white text-stone-500 hover:border-teal-300 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
              onClick={() =>
                setAudio((current) => ({
                  ...current,
                  provider: preset.provider,
                  base_url: preset.base,
                }))
              }
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Provider</span>
            <select
              value={audio.provider}
              onChange={(event) =>
                setAudio((current) => ({ ...current, provider: event.target.value }))
              }
              className="input"
            >
              {providerOptions(AUDIO_PROVIDERS, audio.provider).map((provider) => (
                <option key={provider.value} value={provider.value}>
                  {provider.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Base URL</span>
            <input
              value={audio.base_url}
              onChange={(event) =>
                setAudio((current) => ({ ...current, base_url: event.target.value }))
              }
              className="input font-mono text-xs"
              placeholder="http://host.docker.internal:8000/v1"
            />
            <EndpointSecurityHint />
          </label>
          <div>
            <label className="block">
              <span className="label">API key</span>
              <input
                type="password"
                value={audio.api_key}
                onChange={(event) => {
                  setAudio((current) => ({ ...current, api_key: event.target.value }));
                  setClearAudioKey(false);
                }}
                className="input font-mono text-xs"
                placeholder={audioKeySaved ? "Saved key — leave blank to keep" : "Optional"}
                autoComplete="off"
              />
            </label>
            {audioKeySaved ? (
              <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-400 dark:text-stone-500">
                <span>
                  {clearAudioKey
                    ? "The saved key will be removed when you save."
                    : "A key is stored for this endpoint. It is never shown again."}
                </span>
                <button
                  type="button"
                  className="underline decoration-dotted hover:text-stone-600 dark:hover:text-stone-300"
                  onClick={() => {
                    setClearAudioKey((value) => !value);
                    setAudio((current) => ({ ...current, api_key: "" }));
                  }}
                >
                  {clearAudioKey ? "Keep saved key" : "Remove saved key"}
                </button>
              </span>
            ) : null}
          </div>
          <div>
            <span className="label">Model</span>
            <div className="flex gap-1.5">
              <input
                value={audio.model}
                onChange={(event) =>
                  setAudio((current) => ({ ...current, model: event.target.value }))
                }
                className="input font-mono text-xs"
                placeholder="whisper-1"
                list="audio-models"
              />
              <datalist id="audio-models">
                {audioModels.map((model) => (
                  <option key={model} value={model} />
                ))}
              </datalist>
              <button
                type="button"
                className="btn-secondary shrink-0 px-2.5 py-1.5"
                onClick={() => fetchModels("audio")}
                disabled={audioModelsMutation.isPending}
                title="Fetch available models"
                aria-label="Fetch audio models"
              >
                {audioModelsMutation.isPending ? (
                  <Spinner className="h-4 w-4" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-stone-400 dark:text-stone-500">
              Pick a suggestion or type any model ID.
            </p>
          </div>
          <label>
            <span className="label">Language</span>
            <input
              value={audio.language}
              onChange={(event) =>
                setAudio((current) => ({ ...current, language: event.target.value }))
              }
              className="input"
              placeholder="en (optional)"
            />
          </label>
          <label>
            <span className="label">Custom headers (JSON)</span>
            <textarea
              value={audio.headers}
              onChange={(event) =>
                setAudio((current) => ({ ...current, headers: event.target.value }))
              }
              rows={3}
              className="input resize-y font-mono text-xs"
              spellCheck={false}
              placeholder="{}"
            />
            <p className="mt-1 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
              Values are encrypted server-side and displayed masked on reload. Leave masked
              placeholders unchanged — they are not saved as new secrets.
            </p>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" onClick={saveAudio} disabled={update.isPending}>
            <Save className="h-4 w-4" /> Save audio settings
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => testProvider("audio")}
            disabled={test.isPending}
          >
            <FlaskConical className="h-4 w-4" /> Test connection
          </button>
          <TestResult result={audioTest} />
        </div>
      </section>

      <section className="card p-4">
        <div className="flex items-center gap-2">
          <span className="rounded-xl bg-violet-50 p-2 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">
            <Wand2 className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">
              Automation &amp; review
            </h2>
            <p className="text-[11px] text-stone-400">
              Choose what AI handles after a note is saved.
            </p>
          </div>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(
            [
              ["auto_transcribe", "Transcribe voice notes"],
              ["auto_title", "Suggest titles"],
              ["auto_summary", "Suggest summaries"],
              ["auto_tags", "Suggest tags"],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center gap-2 rounded-xl border border-stone-200 px-3 py-2 text-sm text-stone-600 dark:border-stone-700 dark:text-stone-300"
            >
              <input
                type="checkbox"
                checked={automation[key]}
                onChange={(event) =>
                  setAutomation((current) => ({ ...current, [key]: event.target.checked }))
                }
                className="h-4 w-4 rounded border-stone-300 text-teal-600 focus:ring-teal-500"
              />
              {label}
            </label>
          ))}
        </div>

        <label className="mt-3 block max-w-xs">
          <span className="label">Review mode</span>
          <select
            value={automation.review_mode}
            onChange={(event) =>
              setAutomation((current) => ({ ...current, review_mode: event.target.value }))
            }
            className="input"
          >
            {REVIEW_MODES.map((mode) => (
              <option key={mode.value} value={mode.value}>
                {mode.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="btn-primary mt-3"
          onClick={saveAutomation}
          disabled={update.isPending}
        >
          <Sparkles className="h-4 w-4" /> Save automation
        </button>
      </section>
    </div>
  );
}

function TestResult({ result }: { result: AITestResponse | null }) {
  if (!result) return null;
  const detail = sanitizeDiagnostic(result.detail);
  const status =
    result.status === null ? null : result.status > 0 ? `HTTP ${result.status}` : "No response";
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span
        className={cn(
          "chip inline-flex max-w-full items-center gap-1 border text-[11px]",
          result.ok
            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300",
        )}
        title={detail ?? undefined}
      >
        {result.ok ? <Check className="h-3 w-3" /> : null}
        <span className="truncate">
          {result.ok ? "Connected" : "Failed"}
          {status ? ` · ${status}` : ""}
          {result.latency_ms !== null ? ` · ${result.latency_ms}ms` : ""}
          {result.models.length ? ` · ${result.models.length} models` : ""}
        </span>
      </span>
      {!result.ok && detail ? (
        <span className="max-w-md text-[11px] text-red-600 dark:text-red-400">{detail}</span>
      ) : null}
    </div>
  );
}
