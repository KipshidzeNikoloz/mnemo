import { useEffect, useState } from "react";
import { Info, Sparkles, Wand2 } from "lucide-react";
import { useAISettings, useUpdateAISettings } from "../../api/queries";
import type { AISettingsUpdate } from "../../api/types";
import { ErrorBanner, PageLoader } from "../../components/ui/Feedback";
import { useTransientNotice } from "../../hooks/useTransientNotice";
import { errorMessage } from "../../lib/utils";
import { REVIEW_MODES } from "./aiPresets";
import { SavedNotice } from "./ProviderSection";

interface AutomationForm {
  auto_transcribe: boolean;
  auto_title: boolean;
  auto_summary: boolean;
  auto_tags: boolean;
  review_mode: string;
  custom_prompt: string;
}

const EMPTY_AUTOMATION: AutomationForm = {
  auto_transcribe: false,
  auto_title: true,
  auto_summary: true,
  auto_tags: true,
  review_mode: "review_required",
  custom_prompt: "",
};

export function AIPreferencesTab() {
  const { data, isLoading } = useAISettings();
  const update = useUpdateAISettings();
  const { notice: saved, showNotice: flashSaved } = useTransientNotice(2500);
  const [automation, setAutomation] = useState<AutomationForm>(EMPTY_AUTOMATION);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setAutomation({
      auto_transcribe: data.auto_transcribe,
      auto_title: data.auto_title,
      auto_summary: data.auto_summary,
      auto_tags: data.auto_tags,
      review_mode: data.review_mode || "review_required",
      custom_prompt: data.custom_prompt || "",
    });
  }, [data]);

  if (isLoading) return <PageLoader label="Loading AI preferences" />;

  const saveAutomation = () => {
    setError(null);
    const payload: AISettingsUpdate = automation;
    update.mutate(payload, {
      onSuccess: () => flashSaved("AI preferences saved"),
      onError: (err) => setError(errorMessage(err)),
    });
  };

  return (
    <div className="space-y-4">
      <ErrorBanner message={error} />
      {saved ? <SavedNotice label={saved} /> : null}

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
                className="h-4 w-4 rounded border-stone-300 accent-teal-600 focus:ring-teal-500 dark:accent-teal-500"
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

        <label className="mt-4 block">
          <span className="label">Custom AI instructions</span>
          <textarea
            value={automation.custom_prompt}
            onChange={(event) =>
              setAutomation((current) => ({ ...current, custom_prompt: event.target.value }))
            }
            className="input min-h-28 resize-y font-sans"
            maxLength={4000}
            placeholder="Optional guidance for titles, summaries and tags, e.g. keep summaries under 30 words and prefer concrete nouns."
          />
          <span className="mt-1 flex items-start gap-1.5 text-[11px] text-stone-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            These are extra style preferences appended to the built-in enrichment prompt. The
            JSON output format and English title/summary rules stay enforced.
          </span>
        </label>

        <button
          type="button"
          className="btn-primary mt-3"
          onClick={saveAutomation}
          disabled={update.isPending}
        >
          <Sparkles className="h-4 w-4" /> Save AI preferences
        </button>
      </section>

      <p className="text-[11px] text-stone-400">
        Provider endpoints, models and API keys are configured by an administrator in
        Administration. Your preferences apply to notes you author.
      </p>
    </div>
  );
}
