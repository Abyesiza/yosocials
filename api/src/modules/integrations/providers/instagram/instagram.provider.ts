import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Platform } from '../../../../common/enums/platform.enum.js';
import { PlatformApiError } from '../../../../common/http/http-client.js';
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
import { InstagramApi, type GraphAccount } from './instagram-api.js';
import type {
  InstagramContainer,
  InstagramInsights,
  InstagramMedia,
} from './instagram.types.js';

/** Stored per account. The token lives in the session store under the Instagram user id. */
export interface InstagramCredentials {
  igUserId: string;
}

/** What a finished publish left behind, kept so a second check never publishes twice. */
interface PublishedRecord {
  mediaId: string;
  permalink?: string;
}

const MAX_ITEMS = 10;
const EXPIRED =
  'Instagram didn’t finish preparing this post within 24 hours. Try publishing it again.';
const MEDIA_ID = /^\d+$/;
const INSIGHTS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved'];
const INSIGHTS_SCOPE = 'instagram_manage_insights';
/** Photos are usually ready at once; wait this long before handing over to `checkPublish`. */
const INLINE_WAIT_MS = 8_000;
const POLL_MS = 2_000;

const ALL = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];

@Injectable()
export class InstagramProvider implements PlatformProvider<InstagramCredentials> {
  private readonly logger = new Logger(InstagramProvider.name);

  readonly platform = Platform.Instagram;
  readonly displayName = 'Instagram';
  readonly capabilities: ProviderCapabilities = {
    maxTextLength: 2200,
    lengthUnit: 'characters',
    supportsMetrics: true,
    // Six insights per post, inside the 200 calls an hour per account.
    metricsIntervalMinutes: 60,
    contentStyle:
      'An Instagram caption for a photo, carousel or Reel: a hook in the first line (only about 125 characters show before “more”), short lines, a call to action, then 3 to 5 relevant #hashtags. The media carries the post.',
    // Buffer 2026, Later 2026 and Sprout 2026: weekday late mornings to mid afternoon, and early evenings.
    posting: {
      maxPerDay: 3,
      minSpacingMinutes: 180,
      windows: [
        { days: [2, 3, 4], start: '10:00', end: '15:00', weight: 3 },
        { days: ALL, start: '18:00', end: '21:00', weight: 2 },
        { days: WEEKDAYS, start: '07:00', end: '09:00', weight: 1 },
      ],
      avoid: [{ days: ALL, start: '00:00', end: '06:00', weight: 1 }],
      source:
        'Buffer 2026, Later 2026, Sprout Social 2026 and Hootsuite 2025 studies of Instagram posts',
      limits: [
        '100 posts from apps per account in 24 hours; a carousel counts as one (Instagram Graph API)',
        '200 API calls an hour per account (Instagram Graph API)',
      ],
    },
    connect: 'oauth',
    // developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media (checked 2026-12-20).
    media: {
      required: true,
      video: true,
      maxImages: MAX_ITEMS,
      imageSpec: {
        types: ['image/jpeg'],
        maxBytes: 8 * 1024 * 1024,
        // 1440 wide at 4:5; Instagram scales anything wider down to 1440.
        maxLongSide: 1800,
        maxShortSide: 1440,
        aspect: { min: 4 / 5, max: 1.91, preferred: 4 / 5 },
      },
      videoSpec: {
        types: ['video/mp4', 'video/quicktime'],
        codecs: ['avc', 'hevc'],
        maxBytes: 300 * 1024 * 1024,
        minDurationSec: 3,
        maxDurationSec: 15 * 60,
        maxLongSide: 1920,
        maxShortSide: 1920,
        minFps: 23,
        maxFps: 60,
        aspect: { min: 0.01, max: 10, preferred: 9 / 16 },
      },
    },
  };

  readonly oauth: OAuthConnector;

  constructor(private readonly api: InstagramApi) {
    this.oauth = {
      isConfigured: () => api.isConfigured(),
      authorizeUrl: (state) => api.authorizeUrl(state),
      exchange: async (code) =>
        (await api.exchangeCode(code)).map((igUserId) => ({ igUserId })),
    };
  }

  parseCredentials(): Promise<InstagramCredentials> {
    return Promise.reject(
      new BadRequestException(
        'Instagram connects with “Continue with Instagram”, so there’s nothing to paste.',
      ),
    );
  }

  async verify({ igUserId }: InstagramCredentials): Promise<VerifiedAccount> {
    const user = await this.api.user(igUserId);
    return {
      externalId: user.id,
      handle: `@${user.username}`,
      displayName: user.name || user.username,
      profileUrl: `https://www.instagram.com/${user.username}/`,
      avatarUrl: user.profile_picture_url,
    };
  }

  async fetchAccountStats({
    igUserId,
  }: InstagramCredentials): Promise<AccountStats> {
    const u = await this.api.call<{
      followers_count?: number;
      follows_count?: number;
      media_count?: number;
    }>(igUserId, `/${igUserId}`, {
      query: { fields: 'followers_count,follows_count,media_count' },
    });
    return {
      followers: u.followers_count,
      following: u.follows_count,
      posts: u.media_count,
      raw: { ...u },
    };
  }

  readinessIssues({ media }: ReadinessInput): string[] {
    if (media.length === 0)
      return ['add a photo or video. Instagram posts need media.'];
    if (media.length > 1 && media.some((m) => m.kind === 'video'))
      return ['post one video as a Reel, or up to 10 photos as a carousel.'];
    if (media.length > MAX_ITEMS) return [`use up to ${MAX_ITEMS} photos.`];
    return [];
  }

  async publish(
    { igUserId }: InstagramCredentials,
    input: PublishInput,
  ): Promise<PublishResult> {
    const issues = [
      ...this.readinessIssues(input),
      ...mediaIssues(input.media, this.capabilities.media),
    ];
    if (issues.length > 0)
      throw new BadRequestException(`To post to Instagram, ${issues[0]}`);

    const ig = await this.api.account(igUserId);
    const { text, media } = input;
    // Videos take minutes to process, so only photos are worth waiting for.
    const hasVideo = media.some((m) => m.kind === 'video');
    const wait = hasVideo ? 0 : INLINE_WAIT_MS;

    if (media.length === 1) {
      const id = await this.container(ig, {
        ...this.itemFields(media[0], false),
        caption: text,
      });
      return this.outcome(id, await this.finish(ig, id, wait));
    }

    // A carousel: photos only, since Aby Socials posts don't mix photos and videos.
    const children: string[] = [];
    for (const item of media) {
      children.push(await this.container(ig, this.itemFields(item, true)));
    }
    const id = await this.carousel(ig, children, text);
    return this.outcome(id, await this.finish(ig, id, wait));
  }

  async checkPublish(
    { igUserId }: InstagramCredentials,
    containerId: string,
  ): Promise<PublishCheck> {
    return this.finish(await this.api.account(igUserId), containerId, 0);
  }

  async fetchMetrics(
    { igUserId }: InstagramCredentials,
    externalIds: string[],
  ): Promise<Map<string, PostMetrics>> {
    const result = new Map<string, PostMetrics>();
    const ids = externalIds.filter((id) => MEDIA_ID.test(id));
    if (ids.length === 0) return result;
    const insights = (await this.api.grantedScopes(igUserId)).has(
      INSIGHTS_SCOPE,
    );
    const ig = await this.api.account(igUserId);

    for (const id of ids) {
      if (insights) {
        const counts = await this.insights(ig, id);
        if (counts) {
          result.set(id, {
            likes: counts.likes,
            replies: counts.comments,
            reposts: counts.shares,
            views: counts.views,
            raw: counts,
          });
          continue;
        }
      }
      // Without insights, the public counters are still readable with instagram_basic.
      const media = await ig.call<InstagramMedia>(`/${id}`, {
        query: { fields: 'like_count,comments_count' },
      });
      result.set(id, {
        likes: media.like_count,
        replies: media.comments_count,
        raw: { ...media },
      });
    }
    return result;
  }

  disconnect({ igUserId }: InstagramCredentials): Promise<void> {
    return this.api.forget(igUserId);
  }

  private carousel(
    ig: GraphAccount,
    children: string[],
    caption: string,
  ): Promise<string> {
    return this.container(ig, {
      media_type: 'CAROUSEL',
      children: children.join(','),
      caption,
    });
  }

  private outcome(containerId: string, check: PublishCheck): PublishResult {
    if (check.state === 'failed')
      throw new PlatformApiError(check.reason, 400, false);
    if (check.state === 'published') {
      return {
        externalId: check.externalId!,
        externalUrl: check.externalUrl,
        publishedAt: new Date(),
      };
    }
    // Still processing: `checkPublish` finishes it.
    return {
      externalId: containerId,
      publishedAt: new Date(),
      processing: true,
    };
  }

  private itemFields(
    item: PublishMedia,
    inCarousel: boolean,
  ): Record<string, string> {
    if (item.kind === 'image') {
      return {
        image_url: item.url,
        ...(inCarousel && { is_carousel_item: 'true' }),
      };
    }
    return inCarousel
      ? { media_type: 'VIDEO', video_url: item.url, is_carousel_item: 'true' }
      : { media_type: 'REELS', video_url: item.url, share_to_feed: 'true' };
  }

  private async container(
    ig: GraphAccount,
    form: Record<string, string>,
  ): Promise<string> {
    const { id } = await ig.call<{ id: string }>(`/${ig.igUserId}/media`, {
      method: 'POST',
      form,
    });
    return id;
  }

  /**
   * Publishes the container once Instagram has it ready. Holds a lock and
   * records the result, so overlapping checks publish it only once.
   */
  private async finish(
    ig: GraphAccount,
    containerId: string,
    waitMs: number,
  ): Promise<PublishCheck> {
    const deadline = Date.now() + waitMs;
    let status = await this.status(ig, containerId);
    while (status.status_code === 'IN_PROGRESS' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      status = await this.status(ig, containerId);
    }

    switch (status.status_code) {
      case 'IN_PROGRESS':
        return { state: 'processing' };
      case 'ERROR':
        return { state: 'failed', reason: containerError(status.status) };
      case 'EXPIRED':
        return { state: 'failed', reason: EXPIRED };
    }

    const key = `instagram:container:${containerId}`;
    return this.api.withLock(key, async (store) => {
      let record = await store.load<PublishedRecord>(key);
      if (!record) {
        let mediaId: string;
        try {
          ({ id: mediaId } = await ig.call<{ id: string }>(
            `/${ig.igUserId}/media_publish`,
            { method: 'POST', form: { creation_id: containerId } },
          ));
        } catch (error) {
          // Instagram has no idempotency keys: a request that timed out may have landed.
          if (error instanceof PlatformApiError && error.status === 0) {
            throw new PlatformApiError(
              'We lost contact with Instagram while publishing this. It may have been posted, so check the profile before you try again.',
              0,
              false,
            );
          }
          throw error;
        }
        record = { mediaId, permalink: await this.permalink(ig, mediaId) };
        await store.save(key, Platform.Instagram, record);
      }
      return {
        state: 'published',
        externalId: record.mediaId,
        externalUrl: record.permalink,
      };
    });
  }

  private status(
    ig: GraphAccount,
    containerId: string,
  ): Promise<InstagramContainer> {
    return ig.call<InstagramContainer>(`/${containerId}`, {
      query: { fields: 'id,status_code,status' },
    });
  }

  /** The post's link. Missing it isn't worth failing a post that went out. */
  private async permalink(
    ig: GraphAccount,
    mediaId: string,
  ): Promise<string | undefined> {
    try {
      const media = await ig.call<InstagramMedia>(`/${mediaId}`, {
        query: { fields: 'permalink' },
      });
      return media.permalink;
    } catch (error) {
      this.logger.warn(
        `No permalink for Instagram media ${mediaId}: ${String(error)}`,
      );
      return undefined;
    }
  }

  /** Lifetime insights, or null when Instagram has none for this post (e.g. made before the account turned professional). */
  private async insights(
    ig: GraphAccount,
    mediaId: string,
  ): Promise<Record<string, number> | null> {
    try {
      const { data } = await ig.call<InstagramInsights>(
        `/${mediaId}/insights`,
        { query: { metric: INSIGHTS.join(',') } },
      );
      return Object.fromEntries(
        data.map((m) => [
          m.name,
          m.total_value?.value ?? m.values?.[0]?.value ?? 0,
        ]),
      );
    } catch (error) {
      if (
        error instanceof PlatformApiError &&
        (error.retryable || error.status === 401)
      )
        throw error;
      return null;
    }
  }
}

/** Instagram's container errors end in a code; the common ones get plain advice. */
function containerError(status: string | undefined): string {
  const code = status?.match(/\d{7}/)?.[0];
  const known: Record<string, string> = {
    '2207026':
      'Instagram couldn’t use the video format. Use MP4 or MOV with H.264 video and AAC audio.',
    '2207004': 'The photo is too large for Instagram. Use a JPEG under 8 MB.',
    '2207005': 'Instagram doesn’t take this photo format. Use a JPEG.',
    '2207009':
      'The photo’s shape isn’t supported. Instagram takes photos from 4:5 (portrait) to 1.91:1 (landscape).',
    '2207052': 'Instagram couldn’t download the media. Try again.',
  };
  return (
    (code && known[code]) ??
    'Instagram couldn’t prepare this post. Check the photos or video and try again.'
  );
}
