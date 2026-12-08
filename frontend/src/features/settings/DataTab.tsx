import { useRef, useState, type FormEvent } from "react";
import { Check, Download, FileArchive, FileJson, FileText, Lock, Trash2, Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { exportUrl, type ExportFormat, type ImportResult } from "../../api/client";
import { useImportJournal } from "../../api/queries";
import { ErrorBanner } from "../../components/ui/Feedback";
import { useSpace } from "../../context/SpaceContext";
import { errorMessage } from "../../lib/utils";

const EXPORT_OPTIONS: {
  format: ExportFormat;
  label: string;
  description: string;
  icon: typeof FileArchive;
}[] = [
  {
    format: "zip",
    label: "Export ZIP",
    description: "Notes as Markdown plus every attachment",
    icon: FileArchive,
  },
  {
    format: "json",
    label: "Export JSON",
    description: "Structured notes and metadata for migration",
    icon: FileJson,
  },
  {
    format: "markdown",
    label: "Export Markdown",
    description: "Readable plain-text files, no attachments",
    icon: FileText,
  },
];

export function DataTab() {
  const { spaces, selectedSpaceId } = useSpace();
  const [exportSpaceId, setExportSpaceId] = useState(selectedSpaceId ?? "");
  const [importSpaceId, setImportSpaceId] = useState(selectedSpaceId ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const importJournal = useImportJournal();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const download = (format: ExportFormat) => {
    const link = document.createElement("a");
    link.href = exportUrl({ format, space_id: exportSpaceId || null });
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const submitImport = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setResult(null);
    if (!file) {
      setError("Choose a journal export (.zip, .json or .md) to import.");
      return;
    }
    importJournal.mutate(
      { file, spaceId: importSpaceId || null },
      {
        onSuccess: (imported) => {
          setResult(imported);
          setFile(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-stone-400">
          <Download className="h-4 w-4" /> Export
        </h2>
        <p className="mt-1 text-xs text-stone-400">
          Download a copy of your journal. ZIP includes attachments; JSON and Markdown contain
          notes and metadata.
        </p>
        <label className="mt-3 block max-w-sm">
          <span className="label">Export scope</span>
          <select
            className="input"
            value={exportSpaceId}
            onChange={(event) => setExportSpaceId(event.target.value)}
          >
            <option value="">Personal journal</option>
            {spaces.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {EXPORT_OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <button
                key={option.format}
                type="button"
                className="btn-secondary justify-start text-left"
                onClick={() => download(option.format)}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex flex-col">
                  <span className="text-sm font-semibold">{option.label}</span>
                  <span className="text-[11px] font-normal text-stone-500 dark:text-stone-400">
                    {option.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card p-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-stone-400">
          <Upload className="h-4 w-4" /> Import
        </h2>
        <p className="mt-1 text-xs text-stone-400">
          Bring in a journal exported from this deployment. Notes are added; nothing is
          overwritten.
        </p>
        <form className="mt-3 space-y-3" onSubmit={submitImport}>
          <label className="block">
            <span className="label">Import file</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,.json,.md,.markdown,application/zip,application/json,text/markdown"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError(null);
                setResult(null);
              }}
              className="block w-full text-sm text-stone-600 file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-stone-700 hover:file:bg-stone-200 dark:text-stone-300 dark:file:bg-stone-800 dark:file:text-stone-200 dark:hover:file:bg-stone-700"
            />
          </label>
          <label className="block max-w-sm">
            <span className="label">Import into</span>
            <select
              className="input"
              value={importSpaceId}
              onChange={(event) => setImportSpaceId(event.target.value)}
            >
              <option value="">Personal journal</option>
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn-primary" disabled={importJournal.isPending}>
              <Upload className="h-4 w-4" />
              {importJournal.isPending ? "Importing…" : "Import journal"}
            </button>
            {result ? (
              <span
                role="status"
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-300"
              >
                <Check className="h-3.5 w-3.5" />
                Imported {result.notes_created} note{result.notes_created === 1 ? "" : "s"}
                {result.attachments_created > 0
                  ? ` and ${result.attachments_created} attachment${result.attachments_created === 1 ? "" : "s"}`
                  : ""}
                .
              </span>
            ) : null}
          </div>
          <ErrorBanner message={error} />
        </form>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-stone-400">
            <Trash2 className="h-4 w-4" /> Trash
          </h2>
          <p className="mt-1 text-xs text-stone-400">
            Deleted notes stay recoverable until you remove them permanently.
          </p>
        </div>
        <Link to="/trash" className="btn-secondary">
          Open Trash
        </Link>
      </section>

      <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-stone-400">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Exports are generated on your own server and downloaded directly by your browser. Nothing
        is sent to a third party. Keep export files safe — they contain your journal in plain text.
      </p>
    </div>
  );
}
