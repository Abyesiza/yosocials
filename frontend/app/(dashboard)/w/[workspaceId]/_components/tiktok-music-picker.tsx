"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LuMusic, LuPause, LuPlay, LuSearch, LuTrendingDown, LuTrendingUp, LuX } from "react-icons/lu";
import { Button, Chip, cn, ErrorNote, Field, Input, Select } from "@/app/components/ui";
import { useApi } from "@/app/lib/api/client";
import type { TikTokClip, TikTokDateRange, TikTokMusicChoice, TikTokTrack, TikTokTrackList } from "@/app/lib/api/types";
import { clock, Section } from "./tiktok-controls";
import { useWorkspace } from "./workspace-context";

const PERIODS: [TikTokDateRange, string][] = [["1DAY", "Today"], ["7DAY", "7 days"], ["30DAY", "30 days"], ["90DAY", "90 days"]];
// East Africa first: most Aby Socials creators are there.
const REGIONS = ["US", "GB", "KE", "UG", "TZ", "RW", "NG", "ZA", "GH", "IN", "CA", "AU", "DE", "FR", "BR", "AE"];

const regionName = (code: string) => {
  if (code === "ALL") return "All regions";
  try {
    return new Intl.DisplayNames(["en-GB"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** Plays one preview at a time and stops when the picker closes. */
function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = (clip: TikTokClip) => {
    audio.current?.pause();
    if (playing === clip.id) return setPlaying(null);
    const a = new Audio(clip.previewUrl);
    a.onended = () => setPlaying(null);
    audio.current = a;
    setPlaying(clip.id);
    a.play().catch(() => setPlaying(null));
  };
  return { playing, toggle };
}

/**
 * Picks a trending sound from TikTok’s Commercial Music Library, which is
 * cleared for business use. TikTok adds it to videos posted directly.
 */
export function TikTokMusicPicker({ value, onChange }: { value: TikTokMusicChoice | undefined; onChange: (music: TikTokMusicChoice | undefined) => void }) {
  const { base, workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [region, setRegion] = useState(workspace?.audienceCountry ?? "US");
  const [genre, setGenre] = useState("ALL");
  const [period, setPeriod] = useState<TikTokDateRange>("7DAY");
  const [search, setSearch] = useState("");
  const preview = usePreview();
  const query = new URLSearchParams({ genre, countryCode: region, dateRange: period });
  // Fetched before opening too: the picker stays hidden until TikTok enables the library for Aby Socials.
  const { data, error, isLoading } = useApi<TikTokTrackList>(`${base}/tiktok/music?${query}`, { revalidateOnFocus: false, keepPreviousData: true });

  const regions = useMemo(() => [...new Set([workspace?.audienceCountry, ...REGIONS].filter(Boolean) as string[]), "ALL"], [workspace?.audienceCountry]);
  const needle = search.trim().toLowerCase();
  const tracks = (data?.tracks ?? []).filter((t) => !needle || `${t.title} ${t.artist}`.toLowerCase().includes(needle));

  const choose = (track: TikTokTrack, clip: TikTokClip, kind: TikTokMusicChoice["clip"]) => {
    onChange({ clipId: clip.id, clip: kind, title: track.title, artist: track.artist, durationSec: clip.durationSec });
    setOpen(false);
  };

  if (!data?.available && !value) return null;
  return <Section title="Sound (optional)">{open ? panel() : closed()}</Section>;

  function closed() {
    return value ? (
      <div className="flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><LuMusic className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="truncate font-semibold text-foreground">{value.title}</p>
          <p className="truncate text-xs text-muted-foreground">{value.artist} · {value.clip === "full" ? "Full song" : "Trending part"}{value.durationSec ? ` · ${clock(value.durationSec)}` : ""}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Change</Button>
        <Button size="sm" variant="ghost" aria-label="Remove the sound" onClick={() => onChange(undefined)}><LuX className="h-4 w-4" aria-hidden /></Button>
      </div>
    ) : (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}><LuMusic className="h-4 w-4" aria-hidden /> Add a trending sound</Button>
    );
  }

  function panel() {
    return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Region">
          <Select value={region} onChange={(e) => setRegion(e.target.value)}>
            {regions.map((r) => <option key={r} value={r}>{regionName(r)}</option>)}
          </Select>
        </Field>
        <Field label="Genre">
          <Select value={genre} onChange={(e) => setGenre(e.target.value)}>
            {(data?.genres ?? [{ value: "ALL", label: "All" }]).map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Popular over">
        {PERIODS.map(([v, label]) => <Chip key={v} active={period === v} onClick={() => setPeriod(v)}>{label}</Chip>)}
      </div>
      <div className="relative">
        <LuSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by song or artist" aria-label="Search sounds" className="pl-9" />
      </div>

      <ErrorNote error={error} />
      {data && !data.available && <p className="text-sm text-muted-foreground">{data.reason}</p>}
      {data?.available && tracks.length === 0 && <p className="text-sm text-muted-foreground">No sounds match. Try another genre, region or time.</p>}
      {isLoading && !data && <p className="text-sm text-muted-foreground">Loading popular sounds…</p>}

      {tracks.length > 0 && (
        <ol className={cn("max-h-96 space-y-1 overflow-y-auto overscroll-contain pr-1", isLoading && "opacity-60")} aria-label="Popular sounds">
          {tracks.map((t) => <TrackRow key={t.id} track={t} chosen={value?.clipId} preview={preview} onChoose={choose} />)}
        </ol>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">From TikTok’s Commercial Music Library, cleared for business use.</p>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Close</Button>
      </div>
    </div>
    );
  }
}

function TrackRow({ track, chosen, preview, onChoose }: { track: TikTokTrack; chosen?: string; preview: ReturnType<typeof usePreview>; onChoose: (t: TikTokTrack, clip: TikTokClip, kind: TikTokMusicChoice["clip"]) => void }) {
  const clips = ([["trending", track.trendingClip, "Trending part"], ["full", track.fullClip, "Full song"]] as const).filter(([, c]) => c) as [TikTokMusicChoice["clip"], TikTokClip, string][];
  return (
    <li className="flex items-center gap-3 rounded-xl p-2 hover:bg-muted/60">
      <span className="w-6 shrink-0 text-center text-xs font-semibold tabular-nums text-muted-foreground">{track.rank}</span>
      {track.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- TikTok CDN artwork
        <img src={track.thumbnailUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-muted"><LuMusic className="h-4 w-4 text-muted-foreground" aria-hidden /></span>
      )}
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-medium text-foreground">{track.title}</p>
        <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
          {track.artist}
          <Trend change={track.rankChange} />
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
        {clips.map(([kind, clip, label]) => (
          <span key={kind} className={cn("flex items-center rounded-full border", chosen === clip.id ? "border-primary bg-primary/10" : "border-border")}>
            <button type="button" onClick={() => preview.toggle(clip)} aria-label={`${preview.playing === clip.id ? "Pause" : "Play"} ${label.toLowerCase()} of ${track.title}`} className="grid h-11 w-11 place-items-center rounded-full text-foreground hover:bg-muted sm:h-8 sm:w-8">
              {preview.playing === clip.id ? <LuPause className="h-3.5 w-3.5" aria-hidden /> : <LuPlay className="h-3.5 w-3.5" aria-hidden />}
            </button>
            <button type="button" onClick={() => onChoose(track, clip, kind)} className="min-h-11 pr-3 text-xs font-semibold text-primary sm:min-h-8">
              {chosen === clip.id ? "Chosen" : `Use ${label.toLowerCase()}`} · {clock(clip.durationSec)}
            </button>
          </span>
        ))}
      </div>
    </li>
  );
}

function Trend({ change }: { change: number | null }) {
  if (change === null) return <span className="rounded-full bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">New</span>;
  if (change === 0) return null;
  const up = change > 0;
  const Icon = up ? LuTrendingUp : LuTrendingDown;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[10px] font-semibold", up ? "text-success" : "text-muted-foreground")}>
      <Icon className="h-3 w-3" aria-hidden />
      <span className="sr-only">{up ? "Up" : "Down"}</span> {Math.abs(change)}
    </span>
  );
}
