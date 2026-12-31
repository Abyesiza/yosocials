import { BadRequestException, Injectable } from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import { Platform } from '../../../../common/enums/platform.enum.js';
import type {
  AccountStats,
  OAuthConnector,
  PlatformProvider,
  PostMetrics,
  ProviderCapabilities,
  PublishCheck,
  PublishInput,
  PublishMedia,
  PublishResult,
  ReadinessInput,
  VerifiedAccount,
} from '../../interfaces/platform-provider.interface.js';
import { mediaIssues } from '../../media-spec.js';
import { parseCredentialsDto } from '../../parse-credentials.js';
import { YouTubeApi } from './youtube-api.js';
import {
  DEFAULT_CATEGORY,
  TAGS_TOTAL_MAX,
  tagsLength,
  TITLE_MAX,
  YouTubeOptionsDto,
  type YouTubePrivacy,
} from './youtube-options.dto.js';
import { YouTubeUploader } from './youtube-upload.js';
import type {
  YouTubeChannel,
  YouTubeList,
  YouTubeVideo,
} from './youtube.types.js';

/** Stored per account. The OAuth tokens live in the session store under the channel id. */
export interface YouTubeCredentials {
  channelId: string;
}

/** Settings for one video, as validated by YouTubeOptionsDto. */
interface YouTubeOptions {
  title?: string;
  privacy: YouTubePrivacy;
  madeForKids: boolean;
  categoryId?: string;
  tags?: string[];
  notifySubscribers?: boolean;
  alteredContent?: boolean;
  paidPromotion?: boolean;
}

/** What the composer shows before posting: who the channel is and what it may upload. */
export interface YouTubeCreatorInfo {
  channelTitle: string;
  /** Videos over 15 minutes need a verified channel. */
  longUploads: 'allowed' | 'eligible' | 'disallowed';
  maxDurationSec: number;
}

const SHORT_MAX_SEC = 3 * 60;
const UNVERIFIED_MAX_SEC = 15 * 60;
const LONG_MAX_SEC = 12 * 3600;
const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
const ALL = [0, 1, 2, 3, 4, 5, 6];
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const FAILURE: Record<string, string> = {
  codec:
    'YouTube couldn’t read the video’s format. Export it as MP4 (H.264) and try again.',
  conversion:
    'YouTube couldn’t process the video. Export it again and try once more.',
  emptyFile: 'YouTube received an empty file. Attach the video again.',
  invalidFile:
    'YouTube couldn’t read the video file. Export it again and try once more.',
  tooSmall: 'YouTube says the video file is too small. Attach the full video.',
  uploadAborted: 'The upload to YouTube stopped before it finished. Try again.',
};

const REJECTION: Record<string, string> = {
  copyright:
    'YouTube rejected the video for copyright. Use music and footage you have the rights to.',
  duplicate:
    'YouTube rejected the video as a duplicate of one already on the channel.',
  inappropriate: 'YouTube rejected the video under its Community Guidelines.',
  length:
    'YouTube rejected the video for its length. Videos over 15 minutes need a verified channel: youtube.com/verify.',
  termsOfUse: 'YouTube rejected the video under its Terms of Service.',
  trademark: 'YouTube rejected the video for trademark reasons.',
  uploaderAccountClosed:
    'YouTube rejected the video because the channel is closed.',
  uploaderAccountSuspended:
    'YouTube rejected the video because the channel is suspended.',
  claim: 'YouTube rejected the video because of a rights claim.',
  legal: 'YouTube rejected the video for legal reasons.',
};

@Injectable()
export class YouTubeProvider implements PlatformProvider<YouTubeCredentials> {
  readonly platform = Platform.YouTube;
  readonly displayName = 'YouTube';
  readonly capabilities: ProviderCapabilities = {
    // The post text is the video description.
    maxTextLength: 5000,
    lengthUnit: 'characters',
    supportsMetrics: true,
    // videos.list costs 1 unit per 50 videos.
    metricsIntervalMinutes: 60,
    contentStyle:
      'A YouTube video description. The first 1 to 2 lines show above “more”, so say what the video is about and why to watch. Add useful links or timestamps, and end with 3 #hashtags (the first three show above the title). The first line is the video title unless one is set, so keep it under 70 characters and front-load the key words.',
    posting: {
      maxPerDay: 2,
      minSpacingMinutes: 6 * 60,
      // Weekday afternoons and weekend late mornings; videos take a while to process, so these lead the peak.
      windows: [
        { days: [1, 2, 3, 4, 5], start: '15:00', end: '20:00', weight: 3 },
        { days: [0, 6], start: '10:00', end: '14:00', weight: 2 },
        { days: [4, 5], start: '12:00', end: '15:00', weight: 1 },
      ],
      avoid: [{ days: ALL, start: '00:00', end: '07:00', weight: 1 }],
      source:
        'Buffer and Sprout Social studies of YouTube uploads, re-ranked by each channel’s own results',
      limits: [
        '100 uploads a day for all of Aby Socials together, until Google raises the quota (YouTube Data API)',
        'Videos over 15 minutes need a verified channel (youtube.com/verify)',
      ],
    },
    connect: 'oauth',
    // developers.google.com/youtube/v3/docs/videos and support.google.com/youtube/answer/4603579, checked 2026-12-31.
    media: {
      required: true,
      video: true,
      maxImages: 0,
      imageSpec: null,
      videoSpec: {
        types: ['video/mp4', 'video/quicktime', 'video/webm'],
        codecs: ['avc', 'hevc', 'vp8', 'vp9', 'av1'],
        // YouTube takes up to 256 GB; our storage keeps videos to 512 MB.
        maxBytes: 512 * 1024 * 1024,
        minDurationSec: 1,
        maxDurationSec: LONG_MAX_SEC,
        maxLongSide: 7680,
        maxShortSide: 4320,
        minShortSide: 144,
      },
    },
  };

  readonly oauth: OAuthConnector;

  constructor(
    private readonly api: YouTubeApi,
    private readonly uploader: YouTubeUploader,
  ) {
    this.oauth = {
      isConfigured: () => api.isConfigured(),
      authorizeUrl: (state, verifier) => api.authorizeUrl(state, verifier),
      exchange: async (code, verifier) => ({
        channelId: await api.exchangeCode(code, verifier),
      }),
    };
  }

  parseCredentials(): Promise<YouTubeCredentials> {
    return Promise.reject(
      new BadRequestException(
        'YouTube connects with “Continue with YouTube”, so there’s nothing to paste.',
      ),
    );
  }

  async verify({ channelId }: YouTubeCredentials): Promise<VerifiedAccount> {
    const channel = await this.api.myChannel(channelId);
    const title = channel.snippet?.title || 'YouTube channel';
    const handle = channel.snippet?.customUrl || title;
    const thumbs = channel.snippet?.thumbnails ?? {};
    return {
      externalId: channel.id,
      handle,
      displayName: title,
      profileUrl: channel.snippet?.customUrl
        ? `https://www.youtube.com/${channel.snippet.customUrl}`
        : `https://www.youtube.com/channel/${channel.id}`,
      avatarUrl: (thumbs.medium ?? thumbs.default ?? thumbs.high)?.url,
    };
  }

  parseTargetOptions(raw: unknown): Promise<Record<string, unknown>> {
    return parseCredentialsDto(YouTubeOptionsDto, raw, 'options').then((o) =>
      instanceToPlain(o),
    );
  }

  readinessIssues({ text, media, options }: ReadinessInput): string[] {
    const issues: string[] = [];
    const videos = media.filter((m) => m.kind === 'video');
    if (videos.length === 0)
      issues.push('add a video. YouTube posts are videos.');
    else if (media.length > 1)
      issues.push(
        'attach only one video. YouTube takes one video per post, and no photos.',
      );

    const o = options as YouTubeOptions | null;
    if (!o?.privacy || typeof o.madeForKids !== 'boolean')
      issues.push(
        'choose who can watch, and whether the video is made for kids.',
      );
    if (!titleFor(o?.title, text))
      issues.push('add a title or write the first line of the post.');
    if (o?.tags?.length && tagsLength(o.tags) > TAGS_TOTAL_MAX)
      issues.push(
        `shorten the tags. YouTube allows ${TAGS_TOTAL_MAX} characters of tags in total.`,
      );
    return issues;
  }

  async publish(
    { channelId }: YouTubeCredentials,
    input: PublishInput,
  ): Promise<PublishResult> {
    const issues = [
      ...mediaIssues(input.media, this.capabilities.media),
      ...this.readinessIssues(input),
    ];
    if (issues.length > 0)
      throw new BadRequestException(`To post to YouTube, ${issues[0]}`);

    const o = input.options as unknown as YouTubeOptions;
    const [file] = input.media;
    const video = await this.uploader.upload(
      channelId,
      file,
      {
        snippet: {
          title: titleFor(o.title, input.text)!,
          description: clean(input.text),
          ...(o.tags?.length && { tags: o.tags }),
          categoryId: o.categoryId ?? DEFAULT_CATEGORY,
        },
        status: {
          privacyStatus: o.privacy,
          selfDeclaredMadeForKids: o.madeForKids,
          containsSyntheticMedia: o.alteredContent ?? false,
        },
        // Since 16 Nov 2026 YouTube no longer assumes “no paid promotion”, so always say.
        paidProductPlacementDetails: {
          hasPaidProductPlacement: o.paidPromotion ?? false,
        },
      },
      o.notifySubscribers ?? true,
    );
    return {
      externalId: video.id,
      externalUrl: videoUrl(video.id, file),
      publishedAt: new Date(),
      // YouTube processes the file before it plays; checkPublish follows it.
      processing: video.status?.uploadStatus !== 'processed',
    };
  }

  async checkPublish(
    { channelId }: YouTubeCredentials,
    externalId: string,
  ): Promise<PublishCheck> {
    const { body } = await this.api.call<YouTubeList<YouTubeVideo>>(
      channelId,
      '/videos',
      {
        query: { part: 'status,processingDetails', id: externalId },
      },
    );
    const video = body.items?.[0];
    if (!video)
      return { state: 'processing', note: 'YouTube is processing the video.' };
    const status = video.status ?? {};
    switch (status.uploadStatus) {
      case 'processed':
        return { state: 'published', externalId };
      case 'failed':
        return {
          state: 'failed',
          reason:
            FAILURE[status.failureReason ?? ''] ??
            'YouTube couldn’t process the video. Try uploading it again.',
        };
      case 'rejected':
        return {
          state: 'failed',
          reason:
            REJECTION[status.rejectionReason ?? ''] ??
            'YouTube rejected the video. Check YouTube Studio for details.',
        };
      case 'deleted':
        return { state: 'failed', reason: 'The video was deleted on YouTube.' };
      default:
        return video.processingDetails?.processingStatus === 'failed'
          ? {
              state: 'failed',
              reason:
                'YouTube couldn’t process the video. Try uploading it again.',
            }
          : { state: 'processing', note: 'YouTube is processing the video.' };
    }
  }

  async creatorInfo({
    channelId,
  }: YouTubeCredentials): Promise<YouTubeCreatorInfo> {
    const channel = await this.api.myChannel(channelId, 'snippet,status');
    const long = channel.status?.longUploadsStatus;
    const longUploads =
      long === 'allowed' || long === 'eligible' || long === 'disallowed'
        ? long
        : 'eligible';
    return {
      channelTitle: channel.snippet?.title ?? 'YouTube channel',
      longUploads,
      maxDurationSec:
        longUploads === 'allowed' ? LONG_MAX_SEC : UNVERIFIED_MAX_SEC,
    };
  }

  async fetchMetrics(
    { channelId }: YouTubeCredentials,
    externalIds: string[],
  ): Promise<Map<string, PostMetrics>> {
    const result = new Map<string, PostMetrics>();
    const ids = externalIds.filter((id) => VIDEO_ID.test(id));
    for (let i = 0; i < ids.length; i += 50) {
      const { body } = await this.api.call<YouTubeList<YouTubeVideo>>(
        channelId,
        '/videos',
        {
          query: { part: 'statistics', id: ids.slice(i, i + 50).join(',') },
        },
      );
      for (const video of body.items ?? []) {
        const s = video.statistics ?? {};
        result.set(video.id, {
          views: count(s.viewCount),
          likes: count(s.likeCount),
          replies: count(s.commentCount),
          raw: { ...s },
        });
      }
    }
    return result;
  }

  async fetchAccountStats({
    channelId,
  }: YouTubeCredentials): Promise<AccountStats> {
    const channel: YouTubeChannel = await this.api.myChannel(
      channelId,
      'statistics',
    );
    const s = channel.statistics ?? {};
    return {
      // A channel can hide its subscriber count; then there's nothing to show.
      followers: s.hiddenSubscriberCount ? undefined : count(s.subscriberCount),
      posts: count(s.videoCount),
      raw: { ...s },
    };
  }

  disconnect({ channelId }: YouTubeCredentials): Promise<void> {
    return this.api.forget(channelId);
  }
}

/** YouTube refuses < and > in titles and descriptions; these look the same. */
function clean(text: string): string {
  return text.replace(/</g, '‹').replace(/>/g, '›').trim();
}

/** The chosen title, or the post's first line, within YouTube's 100 characters. */
export function titleFor(
  title: string | undefined,
  text: string,
): string | null {
  const source =
    title?.trim() ||
    text
      .split('\n')
      .find((line) => line.trim())
      ?.trim() ||
    '';
  const chars = Array.from(graphemes.segment(clean(source)), (s) => s.segment);
  if (chars.length === 0) return null;
  return chars.length <= TITLE_MAX
    ? chars.join('')
    : `${chars
        .slice(0, TITLE_MAX - 1)
        .join('')
        .trimEnd()}…`;
}

/** Vertical or square videos up to 3 minutes become Shorts. */
function videoUrl(id: string, file: PublishMedia): string {
  const short =
    file.width != null &&
    file.height != null &&
    file.height >= file.width &&
    (file.durationSec ?? Infinity) <= SHORT_MAX_SEC;
  return short
    ? `https://www.youtube.com/shorts/${id}`
    : `https://www.youtube.com/watch?v=${id}`;
}

function count(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}
