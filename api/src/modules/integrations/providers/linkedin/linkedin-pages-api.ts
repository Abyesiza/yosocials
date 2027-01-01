import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Platform } from '../../../../common/enums/platform.enum.js';
import { PlatformApiError } from '../../../../common/http/http-client.js';
import type { EnvironmentVariables } from '../../../../config/env.validation.js';
import { ProviderSessionsService } from '../../sessions/provider-sessions.service.js';
import { LinkedInClient } from './linkedin-client.js';
import type {
  LinkedInMe,
  LinkedInOrganization,
  LinkedInOrganizationAcls,
  LinkedInShareStatistics,
} from './linkedin.types.js';

/** A Page the member administers. Tokens are kept per member and Page, so disconnecting one Page leaves the others. */
export interface LinkedInPageSession {
  memberId: string;
  organizationId: string;
}

export const sessionIdOf = ({
  memberId,
  organizationId,
}: LinkedInPageSession) => `${memberId}:${organizationId}`;

export const organizationUrn = (organizationId: string) =>
  `urn:li:organization:${organizationId}`;

/** Rest.li 2.0: a URN inside a query value is encoded, the List() around it isn't. */
const list = (urns: string[]) =>
  `List(${urns.map(encodeURIComponent).join(',')})`;

/** Most Pages one sign-in connects; LinkedIn pages the ACL list at 100. */
const MAX_PAGES = 100;

/**
 * The Community Management app (a separate LinkedIn developer app, as LinkedIn
 * requires): company Pages the signed-in member administers, and their
 * statistics.
 */
@Injectable()
export class LinkedInPagesApi extends LinkedInClient {
  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    sessions: ProviderSessionsService,
  ) {
    super(
      {
        platform: Platform.LinkedInPage,
        clientId: config.get('LINKEDIN_PAGES_CLIENT_ID', { infer: true }),
        clientSecret: config.get('LINKEDIN_PAGES_CLIENT_SECRET', {
          infer: true,
        }),
        redirectUri: config.get('LINKEDIN_PAGES_REDIRECT_URI', { infer: true }),
        scopes: config.get('LINKEDIN_PAGES_SCOPES', { infer: true }),
        version: config.get('LINKEDIN_API_VERSION', { infer: true }),
        envPrefix: 'LINKEDIN_PAGES',
      },
      sessions,
    );
  }

  /** Trades the code for tokens and keeps a copy for every Page the member administers. */
  async exchangeCode(code: string): Promise<LinkedInPageSession[]> {
    const res = await this.exchangeTokens(code);
    const { body: me } = await this.send<LinkedInMe>(
      res.access_token,
      '/v2/me',
      {},
      false,
    );
    const { body: acls } = await this.send<LinkedInOrganizationAcls>(
      res.access_token,
      `/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=${MAX_PAGES}`,
      {},
      true,
    );
    const ids = [
      ...new Set(
        acls.elements
          .map((e) => e.organization ?? e.organizationTarget ?? '')
          .map((urn) => /^urn:li:organization:(\d+)$/.exec(urn)?.[1])
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (ids.length === 0) {
      throw new PlatformApiError(
        'You aren’t a super admin of any LinkedIn Page, so there’s nothing to connect. Ask a super admin of the Page to make you one, then connect again.',
        400,
        false,
      );
    }

    const pages = ids.map((organizationId) => ({
      memberId: me.id,
      organizationId,
    }));
    for (const page of pages) await this.saveSession(sessionIdOf(page), res);
    return pages;
  }

  async organization(page: LinkedInPageSession): Promise<LinkedInOrganization> {
    const { body } = await this.call<LinkedInOrganization>(
      sessionIdOf(page),
      `/rest/organizations/${page.organizationId}`,
    );
    return body;
  }

  /** Lifetime organic statistics for the given posts, in one call. */
  async shareStatistics(
    page: LinkedInPageSession,
    postUrns: string[],
  ): Promise<LinkedInShareStatistics> {
    const shares = postUrns.filter((u) => u.startsWith('urn:li:share:'));
    const ugcPosts = postUrns.filter((u) => u.startsWith('urn:li:ugcPost:'));
    const query = [
      'q=organizationalEntity',
      `organizationalEntity=${encodeURIComponent(organizationUrn(page.organizationId))}`,
      ...(shares.length ? [`shares=${list(shares)}`] : []),
      ...(ugcPosts.length ? [`ugcPosts=${list(ugcPosts)}`] : []),
    ].join('&');
    const { body } = await this.call<LinkedInShareStatistics>(
      sessionIdOf(page),
      `/rest/organizationalEntityShareStatistics?${query}`,
    );
    return body;
  }

  async followerCount(page: LinkedInPageSession): Promise<number> {
    const urn = encodeURIComponent(organizationUrn(page.organizationId));
    const { body } = await this.call<{ firstDegreeSize: number }>(
      sessionIdOf(page),
      `/rest/networkSizes/${urn}?edgeType=COMPANY_FOLLOWED_BY_MEMBER`,
    );
    return body.firstDegreeSize;
  }
}
