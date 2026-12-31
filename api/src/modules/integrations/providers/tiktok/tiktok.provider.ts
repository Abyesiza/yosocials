import { BadRequestException, Injectable } from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import { Platform } from '../../../../common/enums/platform.enum.js';
import { PlatformApiError } from '../../../../common/http/http-client.js';
import type {
  AccountStats,
  OAuthConnector,
  PlatformProvider,
  PostMetrics,
  ProviderCapabilities,
  PublishCheck,
  PublishCheckTarget,
  PublishInput,
  PublishResult,
  ReadinessInput,
  VerifiedAccount,
} from '../../interfaces/platform-provider.interface.js';
import { parseCredentialsDto } from '../../parse-credentials.js';
import { TikTokApi } from './tiktok-api.js';
import { TikTokCollab, type CollabEligibility } from './tiktok-collab.js';
import { TikTokOptionsDto } from './tiktok-options.dto.js';
import type {
  TikTokCreatorInfo,
  TikTokPublishStatus,
  TikTokUser,
  TikTokVideo,
} from './tiktok.types.js';

/** Stored per account. The OAuth tokens live in the session store under the open id. */
export interface TikTokCredentials {
  openId: string;
}

export interface TikTokStats {
  followers: number;
  following: number;
  likes: number;
  videos: number;
}

/** What the composer shows before posting, as TikTok's UX guidelines require. */
export interface TikTokCreatorInfoResult {
  nickname: string;
  username: string | null;
  avatarUrl: string | null;
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSec: number | null;
  canDirectPost: boolean;
  canUploadToInbox: boolean;
  /** False until TikTok audits the app: Direct Posts are then “Only me” only. */
  directPostAudited: boolean;
  /** Whether this creator can start collab videos; granted is false without video.collab. */
  collab: CollabEligibility;
}

const MAX_IMAGES = 35;
const VIDEO_QUERY_BATCH = 20;
const PUBLIC_VIDEO_ID = /^\d+$/;
/**
 * TikTok reports PUBLISH_COMPLETE before moderation clears a post; its public
 * id (needed for the link and metrics) appears only once it's visible. Wait
 * this long for it before calling the post published without one.
 */
const MODERATION_WAIT_MS = 48 * 3_600_000;

const FAIL_REASONS: Record<string, string> = {
  file_format_check_failed:
    'TikTok couldn’t read the file format. Use MP4 (H.264), MOV or WebM.',
  duration_check_failed:
    'The video is longer than this TikTok account can post. Use a shorter video.',
  frame_rate_check_failed:
    'The video must be between 23 and 60 frames per second.',
  picture_size_check_failed:
    'The video or photo size isn’t supported (360 to 4096 pixels per side; photos up to 1080p).',
  internal: 'TikTok had a problem on its side. Try again.',
  video_pull_failed: 'TikTok couldn’t download the video. Try again.',
  photo_pull_failed: 'TikTok couldn’t download the photos. Try again.',
  publish_cancelled: 'The post was cancelled on TikTok.',
  auth_removed:
    'Aby Socials’ access to this TikTok account was removed. Reconnect the account to keep posting.',
  spam_risk_too_many_posts:
    'This TikTok account has reached its daily posting limit.',
  spam_risk_user_banned_from_posting:
    'TikTok isn’t letting this account post right now.',
  spam_risk_text: 'TikTok flagged the caption as possible spam.',
  spam_risk: 'TikTok flagged the post as possible spam.',
};

const ALL = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];

@Injectable()
export class TikTokProvider implements PlatformProvider<TikTokCredentials> {
  readonly platform = Platform.TikTok;
  readonly displayName = 'TikTok';
  readonly capabilities: ProviderCapabilities = {
    // Video captions; photo descriptions allow 4000 but share this limit.
    maxTextLength: 2200,
    lengthUnit: 'characters',
    supportsMetrics: true,
    contentStyle:
      'Caption for a short vertical video or photo carousel. Hook in the first line, a short call to action, then 3 to 5 relevant #hashtags. The video or photos carry the post; the caption supports them.',
    // Buffer 2026 (7.1M posts) and Later 2026: evenings and weekend mornings; Sprout 2026: weekday afternoons.
    posting: {
      maxPerDay: 3,
      minSpacingMinutes: 180,
      windows: [
        { days: ALL, start: '18:00', end: '22:00', weight: 3 },
        { days: [0, 6], start: '09:00', end: '13:00', weight: 2 },
        { days: WEEKDAYS, start: '13:00', end: '17:00', weight: 1 },
      ],
      avoid: [{ days: ALL, start: '00:00', end: '07:00', weight: 1 }],
      source:
        'Buffer 2026, Later 2026, Sprout Social 2026 and Hootsuite 2025 studies of TikTok posts',
      limits: [
        'About 15 Direct Posts a day per creator, shared with every app they use (TikTok)',
        '6 publish requests per minute per creator (TikTok API)',
      ],
    },
    connect: 'oauth',
    // developers.tiktok.com/doc/content-posting-api-media-transfer-guide (checked 2026-11-28).
    media: {
      required: true,
      video: true,
      maxImages: MAX_IMAGES,
      imageSpec: {
        types: ['image/jpeg', 'image/webp'],
        maxBytes: 16 * 1024 * 1024,
        // “Maximum 1080p”.
        maxLongSide: 1920,
        maxShortSide: 1080,
        aspect: { preferred: 9 / 16 },
      },
      videoSpec: {
        types: ['video/mp4', 'video/quicktime', 'video/webm'],
        codecs: ['avc', 'hevc', 'vp8', 'vp9'],
        maxBytes: 512 * 1024 * 1024,
        // Each creator's own cap comes from creator info when posting.
        maxDurationSec: 10 * 60,
        maxLongSide: 4096,
        maxShortSide: 4096,
        minShortSide: 360,
        minFps: 23,
        maxFps: 60,
        aspect: { preferred: 9 / 16 },
      },
    },
  };

  readonly oauth: OAuthConnector;

  constructor(
    private readonly api: TikTokApi,
    private readonly collab: TikTokCollab,
  ) {
    this.oauth = {
      isConfigured: () => api.isConfigured(),
      authorizeUrl: (state) => api.authorizeUrl(state),
      exchange: async (code) => ({ openId: await api.exchangeCode(code) }),
    };
  }

  parseCredentials(): Promise<TikTokCredentials> {
    return Promise.reject(
      new BadRequestException(
        'TikTok connects with “Continue with TikTok”; there is nothing to paste.',
      ),
    );
  }

  async verify({ openId }: TikTokCredentials): Promise<VerifiedAccount> {
    const scopes = await this.api.grantedScopes(openId);
    const fields = ['open_id', 'avatar_url', 'display_name'];
    if (scopes.has('user.info.profile')) {
      fields.push('username', 'profile_deep_link');
    }
    const { user } = await this.api.call<{ user: TikTokUser }>(
      openId,
      '/v2/user/info/',
      { query: { fields: fields.join(',') } },
    );
    const name = user.display_name || user.username || 'TikTok account';
    return {
      externalId: user.open_id,
      handle: user.username ? `@${user.username}` : name,
      displayName: name,
      profileUrl:
        user.profile_deep_link ??
        (user.username
          ? `https://www.tiktok.com/@${user.username}`
          : undefined),
      avatarUrl: user.avatar_url,
    };
  }

  /** Follower, like and video counts (user.info.stats); null without that permission. */
  async stats({ openId }: TikTokCredentials): Promise<TikTokStats | null> {
    if (!(await this.api.grantedScopes(openId)).has('user.info.stats')) {
      return null;
    }
    const { user } = await this.api.call<{ user: TikTokUser }>(
      openId,
      '/v2/user/info/',
      {
        query: {
          fields: 'follower_count,following_count,likes_count,video_count',
        },
      },
    );
    return {
      followers: user.follower_count ?? 0,
      following: user.following_count ?? 0,
      likes: user.likes_count ?? 0,
      videos: user.video_count ?? 0,
    };
  }

  parseTargetOptions(raw: unknown): Promise<Record<string, unknown>> {
    return parseCredentialsDto(TikTokOptionsDto, raw, 'options').then((o) =>
      instanceToPlain(o),
    );
  }

  async fetchAccountStats(
    credentials: TikTokCredentials,
  ): Promise<AccountStats> {
    const s = await this.stats(credentials);
    if (!s) return { raw: {} };
    return {
      followers: s.followers,
      following: s.following,
      posts: s.videos,
      likes: s.likes,
      raw: { ...s },
    };
  }

  readinessIssues({ media, options }: ReadinessInput): string[] {
    const issues: string[] = [];
    const videos = media.filter((m) => m.kind === 'video');
    if (media.length === 0) {
      issues.push('add a video or photos. TikTok posts need media.');
    } else if (videos.length === 0 && media.length > MAX_IMAGES) {
      issues.push(`use up to ${MAX_IMAGES} photos.`);
    }
    const o = options as TikTokOptionsDto | null;
    if (!o?.mode) {
      issues.push(
        'choose whether to post directly or send to the TikTok inbox.',
      );
      return issues;
    }
    if (o.mode === 'direct' && !o.privacyLevel) {
      issues.push('choose who can see this post.');
    }
    if (o.mode === 'direct' && !this.api.directPostAudited) {
      if (o.brandedContent) {
        issues.push(
          'send branded content to the TikTok inbox. Until TikTok audits Aby Socials, direct posts must be “Only me”, and branded content can’t be private.',
        );
      } else if (o.privacyLevel && o.privacyLevel !== 'SELF_ONLY') {
        issues.push(
          'choose “Only me”, or send the post to the TikTok inbox. Until TikTok audits Aby Socials, direct posts must be private.',
        );
      }
    }
    if (o.brandedContent && o.privacyLevel === 'SELF_ONLY') {
      issues.push(
        'choose an audience other than “Only me”. Branded content can’t be private.',
      );
    }
    const directVideo = o.mode === 'direct' && videos.length > 0;
    if (o.music && !directVideo) {
      issues.push(
        'remove the track. TikTok adds music from its library only to videos posted directly.',
      );
    }
    if (o.collabInvitees?.length) {
      if (!directVideo) {
        issues.push(
          'remove the collab invites. Collabs are only for videos posted directly.',
        );
      } else if (o.privacyLevel && o.privacyLevel !== 'PUBLIC_TO_EVERYONE') {
        issues.push('set the audience to Everyone. Collab videos are public.');
      }
    }
    if (o.photoCoverIndex !== undefined && o.photoCoverIndex >= media.length) {
      issues.push('choose a cover from the photos in this post.');
    }
    const duration = videos[0]?.durationSec;
    if (
      o.coverTimestampMs !== undefined &&
      duration &&
      o.coverTimestampMs > duration * 1000
    ) {
      issues.push('choose a cover frame from within the video.');
    }
    return issues;
  }

  async creatorInfo({
    openId,
  }: TikTokCredentials): Promise<TikTokCreatorInfoResult> {
    const scopes = await this.api.grantedScopes(openId);
    const canDirectPost = scopes.has('video.publish');
    const canUploadToInbox = scopes.has('video.upload');
    if (!canDirectPost) {
      const account = await this.verify({ openId });
      return {
        nickname: account.displayName,
        username: account.handle.startsWith('@')
          ? account.handle.slice(1)
          : null,
        avatarUrl: account.avatarUrl ?? null,
        privacyLevelOptions: [],
        commentDisabled: false,
        duetDisabled: false,
        stitchDisabled: false,
        maxVideoPostDurationSec: null,
        canDirectPost,
        canUploadToInbox,
        directPostAudited: this.api.directPostAudited,
        collab: { granted: false, eligible: false, limitReached: false },
      };
    }
    const [info, collab] = await Promise.all([
      this.queryCreator(openId),
      this.collabEligibility(openId),
    ]);
    return {
      nickname: info.creator_nickname,
      username: info.creator_username || null,
      avatarUrl: info.creator_avatar_url || null,
      // Unaudited apps may only offer what TikTok will accept.
      privacyLevelOptions: this.api.directPostAudited
        ? info.privacy_level_options
        : info.privacy_level_options.filter((l) => l === 'SELF_ONLY'),
      commentDisabled: info.comment_disabled,
      duetDisabled: info.duet_disabled,
      stitchDisabled: info.stitch_disabled,
      maxVideoPostDurationSec: info.max_video_post_duration_sec,
      canDirectPost,
      canUploadToInbox,
      directPostAudited: this.api.directPostAudited,
      collab,
    };
  }

  async publish(
    { openId }: TikTokCredentials,
    input: PublishInput,
  ): Promise<PublishResult> {
    const issues = this.readinessIssues(input);
    if (issues.length > 0)
      throw new BadRequestException(`To post to TikTok, ${issues[0]}`);
    const o = input.options as unknown as TikTokOptionsDto;
    const video = input.media.find((m) => m.kind === 'video');
    const direct = o.mode === 'direct';

    // TikTok requires fresh creator info before every direct post.
    const creator = direct ? await this.queryCreator(openId) : null;
    if (creator) {
      if (!creator.privacy_level_options.includes(o.privacyLevel!)) {
        throw new BadRequestException(
          'That privacy setting is no longer available for this TikTok account. Pick another one.',
        );
      }
      const max = creator.max_video_post_duration_sec;
      if (video?.durationSec && max && video.durationSec > max) {
        throw new BadRequestException(
          `This TikTok account can post videos up to ${max} seconds; this one is ${Math.round(video.durationSec)}. Use a shorter video.`,
        );
      }
      if (o.collabInvitees?.length) {
        await this.checkCollab(openId, creator, o.collabInvitees);
      }
    }

    const interactions = creator && {
      disable_comment: creator.comment_disabled || !o.allowComment,
      brand_content_toggle: Boolean(o.brandedContent),
      brand_organic_toggle: Boolean(o.brandOrganic),
    };

    let path: string;
    let body: unknown;
    if (video) {
      const source_info = { source: 'PULL_FROM_URL', video_url: video.url };
      path = direct
        ? '/v2/post/publish/video/init/'
        : '/v2/post/publish/inbox/video/init/';
      body = direct
        ? {
            post_info: {
              title: input.text,
              privacy_level: o.privacyLevel,
              ...interactions,
              disable_duet: creator!.duet_disabled || !o.allowDuet,
              disable_stitch: creator!.stitch_disabled || !o.allowStitch,
              is_aigc: Boolean(o.isAigc),
              ...(o.coverTimestampMs !== undefined && {
                video_cover_timestamp_ms: o.coverTimestampMs,
              }),
              ...(o.music && {
                music_sound_info: { music_sound_id: o.music.clipId },
              }),
              ...(o.collabInvitees?.length && {
                collab: { invitee_username: o.collabInvitees },
              }),
            },
            source_info,
          }
        : { source_info };
    } else {
      path = '/v2/post/publish/content/init/';
      body = {
        post_info: {
          title: o.photoTitle ?? '',
          description: input.text,
          ...(direct && {
            privacy_level: o.privacyLevel,
            ...interactions,
            auto_add_music: Boolean(o.autoAddMusic),
          }),
        },
        source_info: {
          source: 'PULL_FROM_URL',
          photo_cover_index: o.photoCoverIndex ?? 0,
          photo_images: input.media.map((m) => m.url),
        },
        post_mode: direct ? 'DIRECT_POST' : 'MEDIA_UPLOAD',
        media_type: 'PHOTO',
      };
    }

    try {
      const { publish_id } = await this.api.call<{ publish_id: string }>(
        openId,
        path,
        { json: body },
      );
      return {
        externalId: publish_id,
        publishedAt: new Date(),
        processing: true,
      };
    } catch (error) {
      // TikTok has no idempotency keys: a request that timed out may have landed.
      if (error instanceof PlatformApiError && error.status === 0) {
        throw new PlatformApiError(
          'We lost contact with TikTok while sending this. It may have been posted, so check the profile before you try again.',
          0,
          false,
        );
      }
      throw error;
    }
  }

  async checkPublish(
    { openId }: TikTokCredentials,
    publishId: string,
    target: PublishCheckTarget,
  ): Promise<PublishCheck> {
    const status = await this.api.call<TikTokPublishStatus>(
      openId,
      '/v2/post/publish/status/fetch/',
      // Video ids are 19-digit numbers in this response.
      { json: { publish_id: publishId }, bigIntsAsStrings: true },
    );
    switch (status.status) {
      case 'SEND_TO_USER_INBOX':
        return { state: 'in_inbox' };
      case 'FAILED':
        return {
          state: 'failed',
          reason:
            FAIL_REASONS[status.fail_reason ?? ''] ??
            'TikTok couldn’t publish this post. Check the video or photos and try again.',
        };
      case 'PUBLISH_COMPLETE': {
        const id = status.publicaly_available_post_id?.[0];
        if (id === undefined) {
          // Private posts never get a public id. Others get one once TikTok's
          // moderation clears them, so keep checking for a while.
          const o = target.options as Partial<TikTokOptionsDto> | null;
          const isPrivate =
            o?.mode === 'direct' && o.privacyLevel === 'SELF_ONLY';
          const sentAt = target.publishedAt?.getTime() ?? 0;
          if (!isPrivate && Date.now() - sentAt < MODERATION_WAIT_MS) {
            return {
              state: 'processing',
              note: 'Posted to TikTok. TikTok is reviewing it, and the link and stats appear once it’s public.',
            };
          }
          return { state: 'published' };
        }
        const [video] = await this.queryVideos(
          openId,
          [String(id)],
          ['id', 'share_url'],
        );
        return {
          state: 'published',
          externalId: String(id),
          externalUrl: video?.share_url,
        };
      }
      default:
        return { state: 'processing' };
    }
  }

  async fetchMetrics(
    { openId }: TikTokCredentials,
    externalIds: string[],
  ): Promise<Map<string, PostMetrics>> {
    const result = new Map<string, PostMetrics>();
    const ids = externalIds.filter((id) => PUBLIC_VIDEO_ID.test(id));
    if (
      ids.length === 0 ||
      !(await this.api.grantedScopes(openId)).has('video.list')
    ) {
      return result;
    }
    for (let i = 0; i < ids.length; i += VIDEO_QUERY_BATCH) {
      const videos = await this.queryVideos(
        openId,
        ids.slice(i, i + VIDEO_QUERY_BATCH),
        ['id', 'like_count', 'comment_count', 'share_count', 'view_count'],
      );
      for (const v of videos) {
        result.set(String(v.id), {
          likes: v.like_count,
          replies: v.comment_count,
          reposts: v.share_count,
          views: v.view_count,
          raw: { ...v },
        });
      }
    }
    return result;
  }

  disconnect({ openId }: TikTokCredentials): Promise<void> {
    return this.api.revoke(openId);
  }

  /** Collab eligibility, or "not granted" when TikTok can't say right now. */
  private async collabEligibility(openId: string): Promise<CollabEligibility> {
    try {
      return await this.collab.eligibility(openId);
    } catch {
      return { granted: true, eligible: false, limitReached: false };
    }
  }

  private async checkCollab(
    openId: string,
    creator: TikTokCreatorInfo,
    invitees: string[],
  ): Promise<void> {
    const own = creator.creator_username?.toLowerCase();
    if (invitees.some((u) => u.toLowerCase() === own)) {
      throw new BadRequestException(
        'You can’t invite your own TikTok account to a collab. Remove it and try again.',
      );
    }
    const collab = await this.collab.eligibility(openId);
    if (!collab.granted) {
      throw new BadRequestException(
        'This TikTok account hasn’t allowed collabs. Reconnect it and allow every permission, or remove the invites.',
      );
    }
    if (!collab.eligible) {
      throw new BadRequestException(
        'TikTok doesn’t let this account start collabs yet (it needs 50,000 followers). Remove the invites to post.',
      );
    }
    if (collab.limitReached) {
      throw new BadRequestException(
        'This TikTok account has used its collabs for this month. Remove the invites to post now.',
      );
    }
  }

  private queryCreator(openId: string): Promise<TikTokCreatorInfo> {
    return this.api.call<TikTokCreatorInfo>(
      openId,
      '/v2/post/publish/creator_info/query/',
      { json: {} },
    );
  }

  private async queryVideos(
    openId: string,
    ids: string[],
    fields: string[],
  ): Promise<TikTokVideo[]> {
    if (!(await this.api.grantedScopes(openId)).has('video.list')) return [];
    const data = await this.api.call<{ videos?: TikTokVideo[] }>(
      openId,
      '/v2/video/query/',
      {
        query: { fields: fields.join(',') },
        json: { filters: { video_ids: ids } },
      },
    );
    return data.videos ?? [];
  }
}
