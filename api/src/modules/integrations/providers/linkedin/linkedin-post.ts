import { BadRequestException } from '@nestjs/common';
import { PlatformApiError } from '../../../../common/http/http-client.js';
import type {
  MediaCapabilities,
  PostingPolicy,
  PublishInput,
  PublishResult,
  ReadinessInput,
} from '../../interfaces/platform-provider.interface.js';
import { mediaIssues } from '../../media-spec.js';
import type { LinkedInClient } from './linkedin-client.js';
import type { LinkedInMediaUploader } from './linkedin-media.js';
import { toLittleText } from './linkedin-text.js';

const ALL = [0, 1, 2, 3, 4, 5, 6];

export const LINKEDIN_MAX_TEXT = 3000;

export const LINKEDIN_CONTENT_STYLE =
  'A professional post for LinkedIn: a strong first line (only about 200 characters show before “see more”), short paragraphs, a clear takeaway or question, and 3 to 5 #hashtags at the end.';

// Images, Videos and MultiImage APIs, and LinkedIn Help a548372 (organic video), checked 2026-11-28.
export const LINKEDIN_MEDIA: MediaCapabilities = {
  required: false,
  video: true,
  maxImages: 20,
  imageSpec: {
    types: ['image/jpeg', 'image/png', 'image/gif'],
    maxBytes: 16 * 1024 * 1024,
    maxLongSide: 8192,
    maxShortSide: 8192,
    maxPixels: 36_152_319,
  },
  videoSpec: {
    types: ['video/mp4'],
    codecs: ['avc'],
    maxBytes: 500 * 1024 * 1024,
    minDurationSec: 3,
    // The API allows 30 minutes, but LinkedIn Help says 15 for organic posts.
    maxDurationSec: 15 * 60,
    maxLongSide: 4096,
    maxShortSide: 2304,
    minShortSide: 144,
    minFps: 10,
    maxFps: 60,
    aspect: { min: 1 / 2.4, max: 2.4 },
  },
};

// Sprout 2026 and Buffer 2026 (4.8M posts): weekday late morning to late afternoon; weekends weakest.
export function linkedInPosting(limits: string[]): PostingPolicy {
  return {
    maxPerDay: 1,
    minSpacingMinutes: 18 * 60,
    windows: [
      { days: [2, 3, 4], start: '11:00', end: '17:00', weight: 3 },
      { days: [3, 4, 5], start: '15:00', end: '18:00', weight: 2 },
      { days: [1], start: '13:00', end: '15:00', weight: 1 },
    ],
    avoid: [
      { days: [0, 6], start: '00:00', end: '24:00', weight: 1 },
      { days: ALL, start: '00:00', end: '08:00', weight: 1 },
      { days: ALL, start: '20:00', end: '24:00', weight: 1 },
    ],
    source:
      'Sprout Social 2026, Buffer 2026 and Later 2026 studies of LinkedIn posts',
    limits,
  };
}

export const POST_URN = /^urn:li:(share|ugcPost):\d+$/;

export function linkedInReadiness({ text, media }: ReadinessInput): string[] {
  return !text.trim() && media.length === 0
    ? ['write something or attach media.']
    : [];
}

/**
 * Posts through the Posts API as `author` (a person or organization URN).
 * `where` names what to check after a lost request: "profile" or "Page".
 */
export async function publishLinkedInPost(
  api: LinkedInClient,
  uploader: LinkedInMediaUploader,
  sessionId: string,
  author: string,
  input: PublishInput,
  where: 'profile' | 'Page',
): Promise<PublishResult> {
  const issues = [
    ...mediaIssues(input.media, LINKEDIN_MEDIA),
    ...linkedInReadiness(input),
  ];
  if (issues.length > 0)
    throw new BadRequestException(`To post to LinkedIn, ${issues[0]}`);

  const urns = await uploader.upload(sessionId, author, input.media);
  const body = {
    author,
    commentary: toLittleText(input.text),
    visibility: 'PUBLIC',
    distribution: {
      feedDistribution: 'MAIN_FEED',
      targetEntities: [],
      thirdPartyDistributionChannels: [],
    },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
    ...(urns.length === 1 && { content: { media: { id: urns[0] } } }),
    ...(urns.length > 1 && {
      content: { multiImage: { images: urns.map((id) => ({ id })) } },
    }),
  };
  try {
    const { headers } = await api.call(sessionId, '/rest/posts', {
      json: body,
    });
    const urn = headers.get('x-restli-id');
    if (!urn) {
      throw new PlatformApiError(
        `LinkedIn didn’t confirm the post. Check the ${where} before you try again.`,
        502,
        false,
      );
    }
    return {
      externalId: urn,
      externalUrl: `https://www.linkedin.com/feed/update/${urn}/`,
      publishedAt: new Date(),
    };
  } catch (error) {
    // LinkedIn has no idempotency keys: a request that timed out may have landed.
    if (error instanceof PlatformApiError && error.status === 0) {
      throw new PlatformApiError(
        `We lost contact with LinkedIn while sending this. It may have been posted, so check the ${where} before you try again.`,
        0,
        false,
      );
    }
    throw error;
  }
}
