import { AudioLines, Check, Cpu, Download, FlaskConical, Save } from "lucide-react";
import type { AITestResponse } from "../../api/types";
import { PasswordInput } from "../../components/ui/PasswordInput";
import { Spinner } from "../../components/ui/Feedback";
import { humanizeProvider } from "../../lib/aiLabels";
import { cn } from "../../lib/utils";
import {
  AI_PRESETS,
  providerOptions,
  type ProviderForm,
  type ProviderKind,
} from "./aiPresets";
import { TestResult } from "./TestResult";

interface ProviderSectionProps {
  kind: ProviderKind;
  form: ProviderForm;
  models: string[];
  keySaved: boolean;
  clearKey: boolean;
  testResult: AITestResponse | null;
  saving: boolean;
  testing: boolean;
  fetchingModels: boolean;
  onChange: (patch: Partial<ProviderForm>) => void;
  onKeyChange: (value: string) => void;
  onToggleClearKey: () => void;
  onSave: () => void;
  onTest: () => void;
  onFetchModels: () => void;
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

export function ProviderSection({
  kind,
  form,
  models,
  keySaved,
  clearKey,
  testResult,
  saving,
  testing,
  fetchingModels,
  onChange,
  onKeyChange,
  onToggleClearKey,
  onSave,
  onTest,
  onFetchModels,
}: ProviderSectionProps) {
  const preset = AI_PRESETS[kind];
  const isText = kind === "text";
  const modelListId = `${kind}-models`;

  return (
    <section className="card p-4">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "rounded-xl p-2",
            isText
              ? "bg-teal-50 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300"
              : "bg-sky-50 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300",
          )}
        >
          {isText ? <Cpu className="h-4 w-4" /> : <AudioLines className="h-4 w-4" />}
        </span>
        <div>
          <h2 className="text-sm font-semibold text-stone-800 dark:text-stone-100">
            {preset.title}
          </h2>
          <p className="text-[11px] text-stone-400">{preset.blurb}</p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {preset.presets.map((item) => (
          <button
            key={item.label}
            type="button"
            className="chip border border-stone-200 bg-white text-stone-500 hover:border-teal-300 hover:text-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
            onClick={() => onChange({ provider: item.provider, base_url: item.base })}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Provider</span>
          <select
            value={form.provider}
            onChange={(event) => onChange({ provider: event.target.value })}
            className="input"
          >
            {providerOptions(preset.providers, form.provider, humanizeProvider).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Base URL</span>
          <input
            value={form.base_url}
            onChange={(event) => onChange({ base_url: event.target.value })}
            className="input font-mono text-xs"
            placeholder={preset.basePlaceholder}
          />
          <EndpointSecurityHint />
        </label>
        <div>
          <PasswordInput
            label="API key"
            value={form.api_key}
            onChange={(event) => onKeyChange(event.target.value)}
            className="font-mono text-xs"
            placeholder={keySaved ? preset.savedKeyPlaceholder : preset.keyPlaceholder}
            autoComplete="off"
          />
          {keySaved ? (
            <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-400 dark:text-stone-500">
              <span>
                {clearKey
                  ? "The saved key will be removed when you save."
                  : "A key is stored for this endpoint. It is never shown again."}
              </span>
              <button
                type="button"
                className="underline decoration-dotted hover:text-stone-600 dark:hover:text-stone-300"
                onClick={onToggleClearKey}
              >
                {clearKey ? "Keep saved key" : "Remove saved key"}
              </button>
            </span>
          ) : null}
        </div>
        <div>
          <span className="label">Model</span>
          <div className="flex gap-1.5">
            <input
              value={form.model}
              onChange={(event) => onChange({ model: event.target.value })}
              className="input font-mono text-xs"
              placeholder={preset.modelPlaceholder}
              list={modelListId}
            />
            <datalist id={modelListId}>
              {models.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
            <button
              type="button"
              className="btn-secondary shrink-0 px-2.5 py-1.5"
              onClick={onFetchModels}
              disabled={fetchingModels}
              title="Fetch available models"
              aria-label={`Fetch ${kind} models`}
            >
              {fetchingModels ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-stone-400 dark:text-stone-500">
            Pick a suggestion or type any model ID.
          </p>
        </div>
        {isText && preset.jsonModes ? (
          <label>
            <span className="label">JSON mode</span>
            <select
              value={form.json_mode ?? "auto"}
              onChange={(event) => onChange({ json_mode: event.target.value })}
              className="input"
            >
              {preset.jsonModes.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {!isText && preset.languagePlaceholder ? (
          <label>
            <span className="label">Language</span>
            <input
              value={form.language ?? ""}
              onChange={(event) => onChange({ language: event.target.value })}
              className="input"
              placeholder={preset.languagePlaceholder}
            />
          </label>
        ) : null}
        <label>
          <span className="label">Custom headers (JSON)</span>
          <textarea
            value={form.headers}
            onChange={(event) => onChange({ headers: event.target.value })}
            rows={3}
            className="input resize-y font-mono text-xs"
            spellCheck={false}
            placeholder={preset.headersPlaceholder}
          />
          <p className="mt-1 text-[11px] leading-snug text-stone-500 dark:text-stone-400">
            Values are encrypted server-side and displayed masked on reload. Leave masked
            placeholders unchanged — they are not saved as new secrets.
          </p>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" onClick={onSave} disabled={saving}>
          <Save className="h-4 w-4" /> Save {kind} settings
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={onTest}
          disabled={testing}
        >
          <FlaskConical className="h-4 w-4" /> Test connection
        </button>
        <TestResult result={testResult} />
      </div>
    </section>
  );
}

export function SavedNotice({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-1.5 rounded-xl bg-teal-50 px-3 py-2 text-xs font-medium text-teal-800 dark:bg-teal-900/30 dark:text-teal-300">
      <Check className="h-3.5 w-3.5" /> {label}
    </div>
  );
}
