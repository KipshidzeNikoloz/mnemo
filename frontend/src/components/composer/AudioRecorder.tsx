import { useEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";

const CANDIDATE_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return CANDIDATE_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  return "webm";
}

interface AudioRecorderProps {
  onRecorded: (file: File) => void;
  disabled?: boolean;
  label?: string;
}

export function AudioRecorder({ onRecorded, disabled, label = "Record voice" }: AudioRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const clipCountRef = useRef(0);
  const discardRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const recorder = recorderRef.current;
      recorderRef.current = null;
      discardRef.current = true;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          /* recorder already stopped */
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const start = async () => {
    setError(null);
    discardRef.current = false;
    if (typeof MediaRecorder === "undefined") {
      setError("Recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        const isCurrent = recorderRef.current === recorder;
        const discarded = isCurrent && discardRef.current;
        if (isCurrent) {
          discardRef.current = false;
          recorderRef.current = null;
          streamRef.current = null;
          if (mountedRef.current) setSeconds(0);
        }
        stream.getTracks().forEach((track) => track.stop());
        if (!isCurrent || discarded || !mountedRef.current) return;
        const type = recorder.mimeType || mimeType || "audio/webm";
        clipCountRef.current += 1;
        const file = new File(
          [new Blob(chunks, { type })],
          `voice-note-${clipCountRef.current}.${extensionFor(type)}`,
          { type },
        );
        onRecorded(file);
      };
      recorder.onerror = () => {
        discardRef.current = true;
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        if (recorderRef.current === recorder) {
          const inactive = recorder.state === "inactive";
          if (!inactive) {
            try {
              recorder.stop();
            } catch {
              /* recorder already stopped */
            }
          } else {
            recorderRef.current = null;
            streamRef.current = null;
          }
          stream.getTracks().forEach((track) => track.stop());
          if (mountedRef.current) {
            setError("Recording failed. Please try again.");
            setRecording(false);
            setSeconds(0);
          }
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      recorderRef.current = null;
      setError("Microphone access was denied.");
      stopTracks();
    }
  };

  const stop = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    } else {
      recorderRef.current = null;
      stopTracks();
    }
    setRecording(false);
  };

  const cancel = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      discardRef.current = true;
      recorder.stop();
    } else {
      discardRef.current = false;
      recorderRef.current = null;
      stopTracks();
    }
    setRecording(false);
    setSeconds(0);
    setError(null);
  };

  if (recording) {
    return (
      <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-full border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300">
        <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-70" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
        </span>
        <span className="tabular-nums" role="timer" aria-label="Recording time">{formatClock(seconds)}</span>
        <button
          type="button"
          onClick={stop}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full transition hover:bg-red-100 sm:min-h-8 sm:min-w-8 dark:hover:bg-red-900/40"
          aria-label="Stop recording"
          title="Stop and keep this clip"
        >
          <Square className="h-4 w-4 fill-current" />
        </button>
        <button
          type="button"
          onClick={cancel}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-[11px] font-semibold transition hover:bg-red-100 sm:min-h-8 dark:hover:bg-red-900/40"
          aria-label="Discard recording"
          title="Discard this recording"
        >
          <X className="h-3.5 w-3.5" />
          <span>Discard</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void start()}
        disabled={disabled}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-700 shadow-sm transition hover:border-teal-300 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:bg-stone-800"
        title={error ?? `${label} — record a voice note`}
        aria-label={label}
      >
        <Mic className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
        <span>{label}</span>
      </button>
      {error ? <span className="text-xs text-red-600 dark:text-red-400">{error}</span> : null}
    </div>
  );
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
