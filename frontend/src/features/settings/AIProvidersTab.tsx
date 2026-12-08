import { useEffect, useState } from "react";
import { Sparkles, Wand2 } from "lucide-react";
import {
  useAISettings,
  useFetchAIModels,
  useTestAIProvider,
  useUpdateAISettings,
} from "../../api/queries";
import type { AISettingsUpdate, AITestResponse } from "../../api/types";
import { ErrorBanner, PageLoader } from "../../components/ui/Feedback";
import { useTransientNotice } from "../../hooks/useTransientNotice";
import { errorMessage } from "../../lib/utils";
import {
  REVIEW_MODES,
  type ProviderForm,
  type ProviderKind,
} from "./aiPresets";
import { ProviderSection, SavedNotice } from "./ProviderSection";

interface AutomationForm {
  auto_transcribe: boolean;
  auto_title: boolean;
  auto_summary: boolean;
  auto_tags: boolean;
  review_mode: string;
}

const EMPTY_TEXT: ProviderForm = {
  provider: "openai_compatible",
  base_url: "",
  api_key: "",
  model: "",
  json_mode: "auto",
  headers: "{}",
};

const EMPTY_AUDIO: ProviderForm = {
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

function draftApiKey(value: string, clear: boolean): string | null {
  if (clear) return "";
  return value.trim() || null;
}

export function AIProvidersTab() {
  const { data, isLoading } = useAISettings();
  const update = useUpdateAISettings();
  const test = useTestAIProvider();
  const textModelsMutation = useFetchAIModels();
  const audioModelsMutation = useFetchAIModels();
  const { notice: saved, showNotice: flashSaved } = useTransientNotice(2500);

  const [text, setText] = useState<ProviderForm>(EMPTY_TEXT);
  const [audio, setAudio] = useState<ProviderForm>(EMPTY_AUDIO);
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

  const patchForm = (kind: ProviderKind, patch: Partial<ProviderForm>) => {
    if (kind === "text") setText((current) => ({ ...current, ...patch }));
    else setAudio((current) => ({ ...current, ...patch }));
  };

  const changeApiKey = (kind: ProviderKind, value: string) => {
    patchForm(kind, { api_key: value });
    if (kind === "text") setClearTextKey(false);
    else setClearAudioKey(false);
  };

  const toggleClearKey = (kind: ProviderKind) => {
    const current = kind === "text" ? clearTextKey : clearAudioKey;
    if (kind === "text") setClearTextKey(!current);
    else setClearAudioKey(!current);
    patchForm(kind, { api_key: "" });
  };

  const formFor = (kind: ProviderKind): ProviderForm => (kind === "text" ? text : audio);
  const clearKeyFor = (kind: ProviderKind): boolean =>
    kind === "text" ? clearTextKey : clearAudioKey;

  const saveProvider = (kind: ProviderKind) => {
    setError(null);
    const form = formFor(kind);
    try {
      const headers = parseHeaders(form.headers);
      const apiKey = form.api_key.trim();
      const apiKeyPatch =
        clearKeyFor(kind) || apiKey ? (clearKeyFor(kind) ? "" : apiKey) : undefined;
      const payload: AISettingsUpdate =
        kind === "text"
          ? {
              text_provider: form.provider,
              text_base_url: form.base_url.trim(),
              text_model: form.model.trim(),
              text_json_mode: form.json_mode ?? "auto",
              text_custom_headers: headers,
              ...(apiKeyPatch !== undefined ? { text_api_key: apiKeyPatch } : {}),
            }
          : {
              audio_provider: form.provider,
              audio_base_url: form.base_url.trim(),
              audio_model: form.model.trim(),
              audio_language: (form.language ?? "").trim(),
              audio_custom_headers: headers,
              ...(apiKeyPatch !== undefined ? { audio_api_key: apiKeyPatch } : {}),
            };
      update.mutate(
        payload,
        {
          onSuccess: () => flashSaved(`${kind === "text" ? "Text" : "Audio"} provider saved`),
          onError: (err) => setError(errorMessage(err)),
        },
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const testProvider = (kind: ProviderKind) => {
    setError(null);
    const form = formFor(kind);
    try {
      if (kind === "text") setTextTest(null);
      else setAudioTest(null);
      test.mutate(
        {
          kind,
          provider: form.provider,
          base_url: form.base_url.trim(),
          api_key: draftApiKey(form.api_key, clearKeyFor(kind)),
          model: form.model.trim(),
          ...(kind === "text"
            ? { json_mode: form.json_mode ?? "auto" }
            : { language: (form.language ?? "").trim() }),
          custom_headers: parseHeaders(form.headers),
        },
        {
          onSuccess: (result) => {
            if (kind === "text") setTextTest(result);
            else setAudioTest(result);
          },
          onError: (err) =>
            setError(`${kind === "text" ? "Text" : "Audio"} connection test failed: ${errorMessage(err)}`),
        },
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const fetchModels = (kind: ProviderKind) => {
    setError(null);
    const form = formFor(kind);
    const setModels = kind === "text" ? setTextModels : setAudioModels;
    const mutation = kind === "text" ? textModelsMutation : audioModelsMutation;
    try {
      mutation.mutate(
        {
          kind,
          provider: form.provider,
          base_url: form.base_url.trim(),
          api_key: draftApiKey(form.api_key, clearKeyFor(kind)),
          custom_headers: parseHeaders(form.headers),
        },
        {
          onSuccess: (result) => {
            setModels(result.models);
            if (!result.models.length) {
              setError(
                `No ${kind} models were reported. Check the endpoint and API key, or type a model name manually.`,
              );
            }
            if (result.models[0]) {
              patchForm(kind, form.model ? {} : { model: result.models[0] });
            }
          },
          onError: (err) =>
            setError(`Could not fetch ${kind} models: ${errorMessage(err)}`),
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

  return (
    <div className="space-y-4">
      <ErrorBanner message={error} />
      {saved ? <SavedNotice label={saved} /> : null}

      <ProviderSection
        kind="text"
        form={text}
        models={textModels}
        keySaved={textKeySaved}
        clearKey={clearTextKey}
        testResult={textTest}
        saving={update.isPending}
        testing={test.isPending}
        fetchingModels={textModelsMutation.isPending}
        onChange={(patch) => patchForm("text", patch)}
        onKeyChange={(value) => changeApiKey("text", value)}
        onToggleClearKey={() => toggleClearKey("text")}
        onSave={() => saveProvider("text")}
        onTest={() => testProvider("text")}
        onFetchModels={() => fetchModels("text")}
      />

      <ProviderSection
        kind="audio"
        form={audio}
        models={audioModels}
        keySaved={audioKeySaved}
        clearKey={clearAudioKey}
        testResult={audioTest}
        saving={update.isPending}
        testing={test.isPending}
        fetchingModels={audioModelsMutation.isPending}
        onChange={(patch) => patchForm("audio", patch)}
        onKeyChange={(value) => changeApiKey("audio", value)}
        onToggleClearKey={() => toggleClearKey("audio")}
        onSave={() => saveProvider("audio")}
        onTest={() => testProvider("audio")}
        onFetchModels={() => fetchModels("audio")}
      />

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
