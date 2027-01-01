import { BadRequestException, Injectable } from '@nestjs/common';
import { Platform } from '../../../../common/enums/platform.enum.js';
import type {
  AccountStats,
  OAuthConnector,
  PlatformProvider,
  PostMetrics,
  ProviderCapabilities,
  PublishInput,
  PublishResult,
  ReadinessInput,
  VerifiedAccount,
} from '../../interfaces/platform-provider.interface.js';
import { LinkedInMediaUploader } from './linkedin-media.js';
import {
  LinkedInPagesApi,
  organizationUrn,
  sessionIdOf,
  type LinkedInPageSession,
} from './linkedin-pages-api.js';
import {
  LINKEDIN_CONTENT_STYLE,
  LINKEDIN_MAX_TEXT,
  LINKEDIN_MEDIA,
  linkedInPosting,
  linkedInReadiness,
  POST_URN,
  publishLinkedInPost,
} from './linkedin-post.js';

/** Stored per account: whose tokens, and which Page. */
export type LinkedInPageCredentials = LinkedInPageSession;

/** Posts per statistics call; keeps URLs well under LinkedIn's length limit. */
const POSTS_PER_CALL = 20;

/**
 * LinkedIn company Pages, through the Community Management API on its own
 * developer app. One sign-in connects every Page the member is a super admin of.
 */
@Injectable()
export class LinkedInPageProvider implements PlatformProvider<LinkedInPageCredentials> {
  readonly platform = Platform.LinkedInPage;
  readonly displayName = 'LinkedIn Page';
  readonly capabilities: ProviderCapabilities = {
    maxTextLength: LINKEDIN_MAX_TEXT,
    lengthUnit: 'characters',
    supportsMetrics: true,
    // One statistics call per Page each time; the Development tier allows 100 calls per member a day.
    metricsIntervalMinutes: 360,
    contentStyle: LINKEDIN_CONTENT_STYLE.replace(
      'A professional post',
      'A company Page post',
    ),
    posting: linkedInPosting([
      'Community Management API Development tier: 500 calls per app and 100 per member a day (LinkedIn API)',
    ]),
    connect: 'oauth',
    media: LINKEDIN_MEDIA,
  };

  readonly oauth: OAuthConnector;
  private readonly uploader: LinkedInMediaUploader;

  constructor(private readonly api: LinkedInPagesApi) {
    this.uploader = new LinkedInMediaUploader(api);
    this.oauth = {
      isConfigured: () => api.isConfigured(),
      authorizeUrl: (state) => api.authorizeUrl(state),
      exchange: (code) => api.exchangeCode(code),
    };
  }

  parseCredentials(): Promise<LinkedInPageCredentials> {
    return Promise.reject(
      new BadRequestException(
        'LinkedIn Pages connect with “Continue with LinkedIn”, so there’s nothing to paste.',
      ),
    );
  }

  async verify(page: LinkedInPageCredentials): Promise<VerifiedAccount> {
    const org = await this.api.organization(page);
    // The logo is an image URN whose download link expires, so there's no avatar to keep.
    return {
      externalId: page.organizationId,
      handle: org.vanityName ?? org.localizedName,
      displayName: org.localizedName,
      profileUrl: org.vanityName
        ? `https://www.linkedin.com/company/${org.vanityName}/`
        : undefined,
    };
  }

  readinessIssues(input: ReadinessInput): string[] {
    return linkedInReadiness(input);
  }

  publish(
    page: LinkedInPageCredentials,
    input: PublishInput,
  ): Promise<PublishResult> {
    return publishLinkedInPost(
      this.api,
      this.uploader,
      sessionIdOf(page),
      organizationUrn(page.organizationId),
      input,
      'Page',
    );
  }

  async fetchMetrics(
    page: LinkedInPageCredentials,
    externalIds: string[],
  ): Promise<Map<string, PostMetrics>> {
    const result = new Map<string, PostMetrics>();
    const urns = externalIds.filter((id) => POST_URN.test(id));
    for (let i = 0; i < urns.length; i += POSTS_PER_CALL) {
      const batch = urns.slice(i, i + POSTS_PER_CALL);
      const { elements } = await this.api.shareStatistics(page, batch);
      const byUrn = new Map(
        elements.map((e) => [e.share ?? e.ugcPost, e.totalShareStatistics]),
      );
      for (const urn of batch) {
        // LinkedIn leaves out posts with no impressions or actions yet.
        const s = byUrn.get(urn) ?? {};
        result.set(urn, {
          likes: s.likeCount ?? 0,
          replies: s.commentCount ?? 0,
          reposts: s.shareCount ?? 0,
          views: s.impressionCount ?? 0,
          raw: { ...s },
        });
      }
    }
    return result;
  }

  async fetchAccountStats(
    page: LinkedInPageCredentials,
  ): Promise<AccountStats> {
    const followers = await this.api.followerCount(page);
    return { followers, raw: { firstDegreeSize: followers } };
  }

  disconnect(page: LinkedInPageCredentials): Promise<void> {
    return this.api.forget(sessionIdOf(page));
  }
}
