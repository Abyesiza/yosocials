import { Injectable } from '@nestjs/common';
import { PlatformApiError } from '../../../../common/http/http-client.js';
import { TikTokApi } from './tiktok-api.js';
import { TIKTOK_GENRES } from './tiktok-genres.js';
import type { TikTokCmlTrack, TikTokSongClip } from './tiktok.types.js';

export const TIKTOK_DATE_RANGES = ['1DAY', '7DAY', '30DAY', '90DAY'] as const;
export type TikTokDateRange = (typeof TIKTOK_DATE_RANGES)[number];

export interface TikTokTrackQuery {
  genre: string;
  countryCode: string;
  dateRange: TikTokDateRange;
}

export interface TikTokClip {
  id: string;
  previewUrl: string;
  durationSec: number;
}

export interface TikTokTrack {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  thumbnailUrl: string | null;
  genres: string[];
  rank: number;
  /** Places climbed since the oldest day in its history (negative: fell); null when new. */
  rankChange: number | null;
  /** Daily ranks, oldest first; null on days it wasn't ranked. */
  history: (number | null)[];
  trendingClip: TikTokClip | null;
  fullClip: TikTokClip | null;
}

export interface TikTokTrackList extends TikTokTrackQuery {
  available: boolean;
  /** Why tracks can't be offered, when `available` is false. */
  reason?: string;
  tracks: TikTokTrack[];
  genres: { value: string; label: string }[];
  fetchedAt: string;
}

/** Popular tracks change daily; TikTok allows 50 requests a minute per app. */
const CACHE_MS = 30 * 60_000;
const CACHE_MAX = 300;
const UNAVAILABLE = new Set(['scope_not_authorized', 'client_not_authorized']);

/** Trending tracks from TikTok's pre-cleared Commercial Music Library. */
@Injectable()
export class TikTokMusic {
  private readonly cache = new Map<
    string,
    { at: number; list: TikTokTrackList }
  >();

  constructor(private readonly api: TikTokApi) {}

  async popular(query: TikTokTrackQuery): Promise<TikTokTrackList> {
    const key = `${query.genre}|${query.countryCode}|${query.dateRange}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.list;

    const list = await this.fetch(query);
    if (this.cache.size >= CACHE_MAX) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    this.cache.set(key, { at: Date.now(), list });
    return list;
  }

  private async fetch(query: TikTokTrackQuery): Promise<TikTokTrackList> {
    const base = {
      ...query,
      genres: TIKTOK_GENRES,
      fetchedAt: new Date().toISOString(),
    };
    try {
      const data = await this.api.callAsApp<{ list?: TikTokCmlTrack[] }>(
        '/v2/discovery/cml/trending_list/',
        {
          genre: query.genre,
          country_code: query.countryCode,
          date_range: query.dateRange,
        },
      );
      const tracks = (data.list ?? [])
        .map(toTrack)
        .filter((t) => t.trendingClip || t.fullClip)
        .sort((a, b) => a.rank - b.rank);
      return { ...base, available: true, tracks };
    } catch (error) {
      const code = codeOf(error);
      if (code && UNAVAILABLE.has(code)) {
        return {
          ...base,
          available: false,
          reason:
            'TikTok hasn’t enabled its Commercial Music Library for Aby Socials yet.',
          tracks: [],
        };
      }
      // TikTok answers invalid_params when a filter combination has no tracks.
      if (code === 'invalid_params') {
        return { ...base, available: true, tracks: [] };
      }
      throw error;
    }
  }
}

function toTrack(t: TikTokCmlTrack): TikTokTrack {
  const history = [...(t.trending_history ?? [])]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => rankOf(d.rank_position_daily));
  const rank = rankOf(t.rank_position) ?? 100;
  const first = history.find((r) => r !== null) ?? null;
  return {
    id: t.commercial_music_id,
    title: t.commercial_music_name,
    artist: t.artist,
    durationSec: t.duration,
    thumbnailUrl: t.thumbnail_url || null,
    genres: t.genres ?? [],
    rank,
    rankChange: first === null || history.length < 2 ? null : first - rank,
    history,
    trendingClip: clipOf(t.trending_song_clip),
    fullClip: clipOf(t.full_duration_song_clip),
  };
}

function clipOf(clip: TikTokSongClip | undefined): TikTokClip | null {
  // "-1" means the track has no clip of this kind.
  if (!clip?.song_clip_id || clip.song_clip_id === '-1' || !clip.preview_url) {
    return null;
  }
  return {
    id: String(clip.song_clip_id),
    previewUrl: clip.preview_url,
    durationSec: clip.duration,
  };
}

function rankOf(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function codeOf(error: unknown): string | undefined {
  return error instanceof PlatformApiError
    ? (error.body as { code?: string } | undefined)?.code
    : undefined;
}
