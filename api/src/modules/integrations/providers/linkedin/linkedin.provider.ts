import { BadRequestException, Injectable } from '@nestjs/common';
import { Platform } from '../../../../common/enums/platform.enum.js';
import type {
  OAuthConnector,
  PlatformProvider,
  PostMetrics,
  ProviderCapabilities,
  PublishInput,
  PublishResult,
  ReadinessInput,
  VerifiedAccount,
} from '../../interfaces/platform-provider.interface.js';
import { LinkedInApi } from './linkedin-api.js';
import { LinkedInMediaUploader } from './linkedin-media.js';
import {
  LINKEDIN_CONTENT_STYLE,
  LINKEDIN_MAX_TEXT,
  LINKEDIN_MEDIA,
  linkedInPosting,
  linkedInReadiness,
  POST_URN,
  publishLinkedInPost,
} from './linkedin-post.js';
import type {
  LinkedInMetricType,
  LinkedInPostAnalytics,
} from './linkedin.types.js';

/** Stored per account. The OAuth tokens live in the session store under the member id. */
export interface LinkedInCredentials {
  memberId: string;
}

const ANALYTICS_SCOPE = 'r_member_postAnalytics';
const METRICS: LinkedInMetricType[] = [
  'IMPRESSION',
  'REACTION',
  'COMMENT',
  'RESHARE',
];

@Injectable()
export class LinkedInProvider implements PlatformProvider<LinkedInCredentials> {
  readonly platform = Platform.LinkedIn;
  readonly displayName = 'LinkedIn';
  readonly capabilities: ProviderCapabilities = {
    maxTextLength: LINKEDIN_MAX_TEXT,
    lengthUnit: 'characters',
    supportsMetrics: true,
    // Four analytics calls per post, under LinkedIn's daily limits.
    metricsIntervalMinutes: 360,
    contentStyle: LINKEDIN_CONTENT_STYLE,
    posting: linkedInPosting([
      '150 Share on LinkedIn calls per member per day, uploads included (LinkedIn API)',
    ]),
    connect: 'oauth',
    media: LINKEDIN_MEDIA,
  };

  readonly oauth: OAuthConnector;

  private readonly uploader: LinkedInMediaUploader;

  constructor(private readonly api: LinkedInApi) {
    this.uploader = new LinkedInMediaUploader(api);
    this.oauth = {
      isConfigured: () => api.isConfigured(),
      authorizeUrl: (state) => api.authorizeUrl(state),
      exchange: async (code) => ({ memberId: await api.exchangeCode(code) }),
    };
  }

  parseCredentials(): Promise<LinkedInCredentials> {
    return Promise.reject(
      new BadRequestException(
        'LinkedIn connects with “Continue with LinkedIn”, so there’s nothing to paste.',
      ),
    );
  }

  async verify({ memberId }: LinkedInCredentials): Promise<VerifiedAccount> {
    const user = await this.api.userInfo(await this.api.accessToken(memberId));
    const name =
      user.name ||
      [user.given_name, user.family_name].filter(Boolean).join(' ') ||
      'LinkedIn member';
    // OpenID Connect gives no vanity URL, so there's no profile link to show.
    return {
      externalId: user.sub,
      handle: name,
      displayName: name,
      avatarUrl: user.picture,
    };
  }

  readinessIssues(input: ReadinessInput): string[] {
    return linkedInReadiness(input);
  }

  publish(
    { memberId }: LinkedInCredentials,
    input: PublishInput,
  ): Promise<PublishResult> {
    return publishLinkedInPost(
      this.api,
      this.uploader,
      memberId,
      `urn:li:person:${memberId}`,
      input,
      'profile',
    );
  }

  /** Needs r_member_postAnalytics (Community Management API); without it there's nothing to read. */
  async fetchMetrics(
    { memberId }: LinkedInCredentials,
    externalIds: string[],
  ): Promise<Map<string, PostMetrics>> {
    const result = new Map<string, PostMetrics>();
    if (!(await this.api.grantedScopes(memberId)).has(ANALYTICS_SCOPE))
      return result;

    for (const urn of externalIds.filter((id) => POST_URN.test(id))) {
      const counts: Partial<Record<LinkedInMetricType, number>> = {};
      for (const metric of METRICS) {
        counts[metric] = await this.total(memberId, urn, metric);
      }
      result.set(urn, {
        likes: counts.REACTION,
        replies: counts.COMMENT,
        reposts: counts.RESHARE,
        views: counts.IMPRESSION,
        raw: counts,
      });
    }
    return result;
  }

  disconnect({ memberId }: LinkedInCredentials): Promise<void> {
    return this.api.forget(memberId);
  }

  private async total(
    memberId: string,
    urn: string,
    metric: LinkedInMetricType,
  ): Promise<number> {
    const kind = urn.startsWith('urn:li:share:') ? 'share' : 'ugc';
    // Rest.li syntax: the URN is encoded, the parentheses and colon are not.
    const query = `q=entity&entity=(${kind}:${encodeURIComponent(urn)})&queryType=${metric}&aggregation=TOTAL`;
    const { body } = await this.api.call<LinkedInPostAnalytics>(
      memberId,
      `/rest/memberCreatorPostAnalytics?${query}`,
    );
    return body.elements.reduce((sum, e) => sum + e.count, 0);
  }
}
