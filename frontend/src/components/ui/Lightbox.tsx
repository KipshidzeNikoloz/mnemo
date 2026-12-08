import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { AttachmentOut } from "../../api/types";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

const ICON_BUTTON =
  "rounded-full p-2 text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:opacity-40";

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

interface LightboxProps {
  images: AttachmentOut[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

export function Lightbox({ images, index, onIndexChange, onClose }: LightboxProps) {
  const current = images[index];
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    setZoom(1);
  }, [current?.url]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key === "ArrowLeft" && images.length > 1) {
        onIndexChange((index - 1 + images.length) % images.length);
        return;
      }
      if (event.key === "ArrowRight" && images.length > 1) {
        onIndexChange((index + 1) % images.length);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom((value) => clampZoom(value + ZOOM_STEP));
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setZoom((value) => clampZoom(value - ZOOM_STEP));
      } else if (event.key === "0") {
        setZoom(1);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [index, images.length, onIndexChange, onClose]);

  if (!current) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[1400] flex flex-col bg-stone-950/90"
      role="dialog"
      aria-modal="true"
      aria-label="Image preview"
    >
      <div className="flex items-center justify-between gap-2 p-3 sm:p-4">
        <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-1">
          <button
            type="button"
            onClick={() => setZoom((value) => clampZoom(value - ZOOM_STEP))}
            disabled={zoom <= MIN_ZOOM}
            className={ICON_BUTTON}
            aria-label="Zoom out (-)"
            title="Zoom out (-)"
          >
            <ZoomOut className="h-5 w-5" />
          </button>
          <span
            className="min-w-12 text-center text-xs tabular-nums text-stone-200"
            aria-live="polite"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((value) => clampZoom(value + ZOOM_STEP))}
            disabled={zoom >= MAX_ZOOM}
            className={ICON_BUTTON}
            aria-label="Zoom in (+)"
            title="Zoom in (+)"
          >
            <ZoomIn className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className={ICON_BUTTON}
            aria-label="Reset zoom (0)"
            title="Reset zoom (0)"
          >
            <RotateCcw className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-1">
          <a
            href={current.url}
            download={current.original_filename}
            className={ICON_BUTTON}
            aria-label="Download image"
            title="Download image"
          >
            <Download className="h-5 w-5" />
          </a>
          <a
            href={current.url}
            target="_blank"
            rel="noopener noreferrer"
            className={ICON_BUTTON}
            aria-label="Open original in a new tab"
            title="Open original"
          >
            <ExternalLink className="h-5 w-5" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className={ICON_BUTTON}
            aria-label="Close preview"
            title="Close (Esc)"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
        className={`flex min-h-0 flex-1 overflow-auto p-3 sm:p-4 ${
          zoom > 1 ? "items-start justify-start" : "items-center justify-center"
        }`}
      >
        <img
          src={current.url}
          alt={current.original_filename}
          className="max-h-full max-w-full rounded-lg object-contain"
          style={{ transform: `scale(${zoom})` }}
          draggable={false}
        />
      </div>

      <div className="flex flex-col items-center gap-2 px-4 pb-4 pt-1 text-sm text-stone-200">
        <span className="max-w-[80vw] truncate">{current.original_filename}</span>
        {images.length > 1 ? (
          <div className="flex items-center gap-4">
            <button
              type="button"
              className={ICON_BUTTON}
              onClick={() => onIndexChange((index - 1 + images.length) % images.length)}
              aria-label="Previous image"
              title="Previous image"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <span className="text-xs tabular-nums text-stone-400">
              {index + 1} / {images.length}
            </span>
            <button
              type="button"
              className={ICON_BUTTON}
              onClick={() => onIndexChange((index + 1) % images.length)}
              aria-label="Next image"
              title="Next image"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
