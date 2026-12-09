import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";

const CANDIDATE_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
const BAR_COUNT = 28;
const IDLE_LEVELS = Array.from({ length: BAR_COUNT }, (_, index) =>
  0.16 + ((index * 7) % 5) * 0.05,
);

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
  onRecordingChange?: (recording: boolean) => void;
  trailing?: ReactNode;
}

export function AudioRecorder({
  onRecorded,
  disabled,
  label = "Record voice",
  onRecordingChange,
  trailing,
}: AudioRecorderProps) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [levels, setLevels] = useState<number[]>(IDLE_LEVELS);
  const [announcement, setAnnouncement] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const clipCountRef = useRef(0);
  const discardRef = useRef(false);
  const mountedRef = useRef(true);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const frameRef = useRef<number | null>(null);

  const stopVisualizer = () => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    analyserRef.current = null;
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {
        /* context already closed */
      });
      audioContextRef.current = null;
    }
    if (mountedRef.current) setLevels(IDLE_LEVELS);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      stopVisualizer();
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
    stopVisualizer();
  };

  const startVisualizer = (stream: MediaStream) => {
    const AudioContextClass =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      const context = new AudioContextClass();
      audioContextRef.current = context;
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      analyserRef.current = analyser;
      const data = new Uint8Array(analyser.frequencyBinCount);
      const binSpan = Math.max(1, Math.floor(data.length / BAR_COUNT));
      let lastUpdate = 0;
      const tick = (time: number) => {
        if (!mountedRef.current || !analyserRef.current) return;
        if (time - lastUpdate >= 70) {
          analyserRef.current.getByteFrequencyData(data);
          const next: number[] = [];
          for (let index = 0; index < BAR_COUNT; index += 1) {
            let sum = 0;
            const from = index * binSpan;
            const to = Math.min(data.length, from + binSpan);
            for (let bin = from; bin < to; bin += 1) sum += data[bin];
            const average = sum / Math.max(1, to - from);
            next.push(Math.max(0.08, Math.min(1, average / 190)));
          }
          setLevels(next);
          lastUpdate = time;
        }
        frameRef.current = window.requestAnimationFrame(tick);
      };
      frameRef.current = window.requestAnimationFrame(tick);
    } catch {
      stopVisualizer();
    }
  };

  const start = async () => {
    setError(null);
    setAnnouncement("");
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
        stopVisualizer();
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
            setAnnouncement("Recording failed. Please try again.");
            onRecordingChange?.(false);
          }
        }
        stopVisualizer();
      };
      recorderRef.current = recorder;
      recorder.start();
      startVisualizer(stream);
      setRecording(true);
      setSeconds(0);
      setAnnouncement("Recording started.");
      onRecordingChange?.(true);
      timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      recorderRef.current = null;
      setError("Microphone access was denied.");
      setAnnouncement("Microphone access was denied.");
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
    stopVisualizer();
    setRecording(false);
    setAnnouncement("Recording stopped. Clip saved.");
    onRecordingChange?.(false);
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
    stopVisualizer();
    setRecording(false);
    setSeconds(0);
    setError(null);
    setAnnouncement("Recording discarded.");
    onRecordingChange?.(false);
  };

  if (recording) {
    return (
      <div className="w-full min-w-0">
        <span className="sr-only" role="status" aria-live="polite">
          {announcement}
        </span>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 rounded-full border border-quiet bg-[var(--accent-coral-soft)] px-2 py-2 sm:gap-x-4 sm:px-3">
          <button
            type="button"
            onClick={stop}
            className="btn-coral inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold sm:px-5"
            title="Stop and keep this clip"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Stop
          </button>
          <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums text-quiet">
            <span
              className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--accent-coral)]"
              aria-hidden="true"
            />
            <span role="timer" aria-label="Recording time">
              {formatClock(seconds)}
            </span>
          </span>
          <div
            className="order-last flex h-7 min-w-0 basis-full flex-1 items-center justify-center gap-[3px] overflow-hidden sm:order-none sm:basis-auto"
            aria-hidden="true"
          >
            {levels.map((level, index) => (
              <span
                key={index}
                className="w-[2px] shrink-0 animate-pulse rounded-full bg-[var(--accent-mint)] transition-[height] duration-75"
                style={{ height: `${Math.max(4, Math.round(level * 28))}px`, animationDelay: `${index * 40}ms` }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={cancel}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-2 text-quiet transition hover:bg-white/[0.06] hover:text-[var(--accent-coral-text)]"
            aria-label="Discard recording"
            title="Discard this recording"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          {trailing ? <div className="shrink-0">{trailing}</div> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void start()}
        disabled={disabled}
        className={cn(
          "btn-mint inline-flex min-h-[60px] w-full max-w-[19rem] items-center gap-2.5 rounded-full px-2.5 py-2 text-left shadow-none transition sm:min-h-[64px] sm:w-auto",
        )}
        title={error ?? `${label} — record a voice note`}
        aria-label={label}
      >
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent-mint-ink)] text-[var(--accent-mint)]"
          aria-hidden="true"
        >
          <Mic className="h-5 w-5" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{label}</span>
          <span className="block text-[11px] leading-tight opacity-80">Speak it, we write it down</span>
        </span>
      </button>
      {error ? (
        <span className="w-full text-xs text-[var(--accent-coral-text)]" role="alert">
          {error}
        </span>
      ) : null}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
