"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/app/components/ui";
import { clock } from "./tiktok-controls";

/** Scrubs the video to choose the frame TikTok shows as the cover. */
export function VideoCoverPicker({ url, durationSec, valueMs, onChange }: { url: string; durationSec: number | null; valueMs: number | undefined; onChange: (ms: number | undefined) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [length, setLength] = useState(durationSec ?? 0);
  const at = (valueMs ?? 0) / 1000;

  useEffect(() => {
    const v = video.current;
    if (v && Math.abs(v.currentTime - at) > 0.05) v.currentTime = at;
  }, [at]);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <video
        ref={video}
        src={url}
        muted
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => setLength(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : (durationSec ?? 0))}
        className="aspect-[9/16] w-24 shrink-0 rounded-xl bg-muted object-cover"
        aria-label="Cover preview"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <input
          type="range"
          min={0}
          max={Math.max(length, 0.1)}
          step={0.1}
          value={Math.min(at, length)}
          disabled={!length}
          onChange={(e) => onChange(Math.round(Number(e.target.value) * 1000))}
          aria-label="Cover frame"
          aria-valuetext={`${clock(at)} of ${clock(length)}`}
          className="w-full accent-[hsl(var(--primary))]"
        />
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="tabular-nums">Frame at {clock(at)}</span>
          {valueMs !== undefined && (
            <button type="button" onClick={() => onChange(undefined)} className="min-h-11 font-medium text-primary underline-offset-4 hover:underline sm:min-h-0">
              Use the first frame
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Chooses which photo of a carousel is its cover. */
export function PhotoCoverPicker({ urls, value, onChange }: { urls: string[]; value: number | undefined; onChange: (index: number) => void }) {
  const chosen = value ?? 0;
  return (
    <div role="radiogroup" aria-label="Cover photo" className="flex gap-2 overflow-x-auto pb-1">
      {urls.map((url, i) => (
        <button
          key={url}
          type="button"
          role="radio"
          aria-checked={chosen === i}
          aria-label={`Photo ${i + 1}`}
          onClick={() => onChange(i)}
          className={cn("relative h-24 w-16 shrink-0 overflow-hidden rounded-xl border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", chosen === i ? "border-primary" : "border-transparent opacity-70 hover:opacity-100")}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- user media from the post */}
          <img src={url} alt="" className="h-full w-full object-cover" />
          {chosen === i && <span className="absolute inset-x-0 bottom-0 bg-primary py-0.5 text-center text-[10px] font-semibold text-primary-foreground">Cover</span>}
        </button>
      ))}
    </div>
  );
}
