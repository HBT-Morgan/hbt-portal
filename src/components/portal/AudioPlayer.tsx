import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { formatTime } from "@/lib/lesson-media";

/** HBT-styled audio player. `start` seeks once loaded; `onPosition` is called every ~10s, on pause and at the end. */
export function AudioPlayer({ src, title, start = 0, onPosition, mini = false }: {
  src: string; title: string; start?: number; onPosition?: (sec: number) => void; mini?: boolean;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const lastSaved = useRef(0);
  const seeded = useRef(false);
  useEffect(() => { seeded.current = false; }, [src]);

  const save = (sec: number) => { lastSaved.current = sec; onPosition?.(Math.floor(sec)); };
  return (
    <div className={`flex items-center gap-3 rounded-xl border bg-card ${mini ? "px-2.5 py-2" : "p-4"}`} data-audio-player>
      <audio
        ref={ref} src={src} preload="metadata"
        onLoadedMetadata={(e) => {
          const a = e.currentTarget; setDur(a.duration);
          if (!seeded.current && start > 0 && start < a.duration - 3) a.currentTime = start;
          seeded.current = true;
        }}
        onTimeUpdate={(e) => { const c = e.currentTarget.currentTime; setT(c); if (Math.abs(c - lastSaved.current) >= 10) save(c); }}
        onPlay={() => setPlaying(true)}
        onPause={(e) => { setPlaying(false); save(e.currentTarget.currentTime); }}
        onEnded={() => { setPlaying(false); save(0); }}
      />
      <button
        type="button" aria-label={playing ? `Pause ${title}` : `Play ${title}`}
        onClick={() => (playing ? ref.current?.pause() : void ref.current?.play())}
        className={`flex shrink-0 items-center justify-center rounded-full bg-terracotta text-primary-foreground hover:bg-terracotta-hover ${mini ? "h-8 w-8" : "h-11 w-11"}`}
      >
        {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
      </button>
      <div className="min-w-0 flex-1">
        {!mini && <p className="mb-1 truncate font-display text-base font-semibold">{title}</p>}
        <input
          type="range" min={0} max={dur || 0} step={1} value={t} aria-label={`Seek ${title}`}
          onChange={(e) => { if (ref.current) ref.current.currentTime = Number(e.target.value); }}
          className="block w-full accent-terracotta"
        />
        <div className="mt-0.5 flex justify-between text-xs tabular-nums text-muted-foreground">
          <span>{formatTime(t)}</span><span data-audio-duration>{dur ? formatTime(dur) : "--:--"}</span>
        </div>
      </div>
    </div>
  );
}
