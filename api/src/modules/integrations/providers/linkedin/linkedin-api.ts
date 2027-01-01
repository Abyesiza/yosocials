import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Platform } from '../../../../common/enums/platform.enum.js';
import type { EnvironmentVariables } from '../../../../config/env.validation.js';
import { ProviderSessionsService } from '../../sessions/provider-sessions.service.js';
import { LinkedInClient } from './linkedin-client.js';
import type { LinkedInUserInfo } from './linkedin.types.js';

/** The personal-profile app (Sign In with LinkedIn + Share on LinkedIn). Sessions are member ids. */
@Injectable()
export class LinkedInApi extends LinkedInClient {
  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    sessions: ProviderSessionsService,
  ) {
    super(
      {
        platform: Platform.LinkedIn,
        clientId: config.get('LINKEDIN_CLIENT_ID', { infer: true }),
        clientSecret: config.get('LINKEDIN_CLIENT_SECRET', { infer: true }),
        redirectUri: config.get('LINKEDIN_REDIRECT_URI', { infer: true }),
        scopes: config.get('LINKEDIN_SCOPES', { infer: true }),
        version: config.get('LINKEDIN_API_VERSION', { infer: true }),
        envPrefix: 'LINKEDIN',
      },
      sessions,
    );
  }

  /** Trades the authorization code for tokens and stores them. Returns the member id. */
  async exchangeCode(code: string): Promise<string> {
    const res = await this.exchangeTokens(code);
    // The token response doesn't say whose it is.
    const user = await this.userInfo(res.access_token);
    await this.saveSession(user.sub, res);
    return user.sub;
  }

  async userInfo(accessToken: string): Promise<LinkedInUserInfo> {
    const { body } = await this.send<LinkedInUserInfo>(
      accessToken,
      '/v2/userinfo',
      {},
      false,
    );
    return body;
  }
}
