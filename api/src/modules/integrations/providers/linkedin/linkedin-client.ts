import {
  PlatformApiError,
  requestJson,
  requestWithHeaders,
  type RequestOptions,
} from '../../../../common/http/http-client.js';
import type { Platform } from '../../../../common/enums/platform.enum.js';
import type { ProviderSessionStore } from '../../interfaces/provider-session-store.interface.js';
import { ProviderSessionsService } from '../../sessions/provider-sessions.service.js';
import type {
  LinkedInErrorBody,
  LinkedInTokenResponse,
} from './linkedin.types.js';

export const LINKEDIN_API = 'https://api.linkedin.com';
const OAUTH = 'https://www.linkedin.com/oauth/v2';
/** Refresh (where LinkedIn allows it) this long before the 60-day token runs out. */
const REFRESH_MARGIN_MS = 24 * 3_600_000;

/** OAuth tokens for one LinkedIn member, kept encrypted in the session store. */
interface LinkedInTokens {
  accessToken: string;
  expiresAt: number;
  refreshToken: string | null;
  refreshExpiresAt: number | null;
  scope: string;
}

const RECONNECT =
  'Your LinkedIn connection has expired or was removed. Reconnect the account to keep posting.';

/** One LinkedIn developer app: its credentials, and where its tokens are kept. */
export interface LinkedInAppConfig {
  /** Session keys are `{platform}:{sessionId}`. */
  platform: Platform;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  scopes: string;
  version: string;
  /** Env variable prefix, named when the app isn't set up. */
  envPrefix: string;
}

type CallInit = Pick<
  RequestOptions,
  'method' | 'json' | 'headers' | 'timeoutMs'
>;

/**
 * LinkedIn API client for one developer app: the OAuth handshake, tokens per
 * session (60 days, refreshed only for apps LinkedIn has approved for refresh
 * tokens), and versioned REST calls with LinkedIn's errors turned into
 * PlatformApiErrors. A session is a member (profiles) or a member and Page.
 */
export abstract class LinkedInClient {
  constructor(
    private readonly config: LinkedInAppConfig,
    protected readonly sessions: ProviderSessionsService,
  ) {}

  isConfigured(): boolean {
    const { clientId, clientSecret, redirectUri } = this.config;
    return Boolean(clientId && clientSecret && redirectUri);
  }

  authorizeUrl(state: string): string {
    const { clientId, redirectUri } = this.app();
    const url = new URL(`${OAUTH}/authorization`);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: this.config.scopes,
    }).toString();
    return url.toString();
  }

  /** Trades the authorization code for tokens, without storing them yet. */
  protected exchangeTokens(code: string): Promise<LinkedInTokenResponse> {
    const { redirectUri } = this.app();
    return this.tokenCall({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });
  }

  /** Stores freshly exchanged tokens under a session. */
  protected async saveSession(
    sessionId: string,
    res: LinkedInTokenResponse,
  ): Promise<void> {
    await this.store(sessionId, res);
  }

  async grantedScopes(sessionId: string): Promise<Set<string>> {
    return new Set((await this.tokens(sessionId)).scope.split(/[\s,]+/));
  }

  /** The session's access token, for calls to signed upload URLs. */
  async accessToken(sessionId: string): Promise<string> {
    return (await this.tokens(sessionId)).accessToken;
  }

  /** Calls a versioned `/rest` endpoint for this session. `path` may carry a Rest.li query, already encoded. */
  async call<T>(
    sessionId: string,
    path: string,
    init: CallInit = {},
  ): Promise<{ body: T; headers: Headers }> {
    const { accessToken } = await this.tokens(sessionId);
    return this.send<T>(accessToken, path, init, true);
  }

  /** Forgets the session's tokens. LinkedIn has no revoke endpoint for this flow. */
  async forget(sessionId: string): Promise<void> {
    await this.sessions.remove(this.key(sessionId));
  }

  protected async send<T>(
    accessToken: string,
    path: string,
    init: CallInit,
    versioned: boolean,
  ): Promise<{ body: T; headers: Headers }> {
    try {
      return await requestWithHeaders<T>(`${LINKEDIN_API}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${accessToken}`,
          ...(versioned && {
            'linkedin-version': this.config.version,
            'x-restli-protocol-version': '2.0.0',
          }),
          ...init.headers,
        },
        timeoutMs: init.timeoutMs ?? 30_000,
      });
    } catch (error) {
      throw this.rewrite(error);
    }
  }

  private async tokens(sessionId: string): Promise<LinkedInTokens> {
    const key = this.key(sessionId);
    const tokens = await this.sessions.load<LinkedInTokens>(key);
    if (!tokens) throw new PlatformApiError(RECONNECT, 401, false);
    if (this.fresh(tokens)) return tokens;
    if (!this.canRefresh(tokens)) {
      if (tokens.expiresAt > Date.now()) return tokens;
      throw new PlatformApiError(RECONNECT, 401, false);
    }

    return this.sessions.withLock(key, async (locked) => {
      // Another process may have refreshed while we waited for the lock.
      const current = await locked.load<LinkedInTokens>(key);
      if (!current) throw new PlatformApiError(RECONNECT, 401, false);
      if (this.fresh(current) || !this.canRefresh(current)) return current;
      const res = await this.tokenCall({
        grant_type: 'refresh_token',
        refresh_token: current.refreshToken!,
      }).catch((error: unknown) => {
        if (error instanceof PlatformApiError && !error.retryable) {
          throw new PlatformApiError(RECONNECT, 401, false);
        }
        throw error;
      });
      return this.store(sessionId, res, current, locked);
    });
  }

  private fresh(tokens: LinkedInTokens): boolean {
    return tokens.expiresAt - REFRESH_MARGIN_MS > Date.now();
  }

  private canRefresh(tokens: LinkedInTokens): boolean {
    return Boolean(
      tokens.refreshToken && (tokens.refreshExpiresAt ?? 0) > Date.now(),
    );
  }

  private async tokenCall(
    form: Record<string, string>,
  ): Promise<LinkedInTokenResponse> {
    const { clientId, clientSecret } = this.app();
    const res = await requestJson<LinkedInTokenResponse>(
      `${OAUTH}/accessToken`,
      {
        form: { ...form, client_id: clientId, client_secret: clientSecret },
      },
    );
    if (!res?.access_token) {
      throw new PlatformApiError(
        'LinkedIn didn’t accept the sign-in. Try connecting again.',
        400,
        false,
      );
    }
    return res;
  }

  private async store(
    sessionId: string,
    res: LinkedInTokenResponse,
    previous: LinkedInTokens | null = null,
    sessions: ProviderSessionStore = this.sessions,
  ): Promise<LinkedInTokens> {
    const now = Date.now();
    const tokens: LinkedInTokens = {
      accessToken: res.access_token,
      expiresAt: now + res.expires_in * 1000,
      // A refresh returns the same refresh token with its original expiry.
      refreshToken: res.refresh_token ?? previous?.refreshToken ?? null,
      refreshExpiresAt: res.refresh_token_expires_in
        ? now + res.refresh_token_expires_in * 1000
        : (previous?.refreshExpiresAt ?? null),
      scope: res.scope ?? previous?.scope ?? '',
    };
    await sessions.save(this.key(sessionId), this.config.platform, tokens);
    return tokens;
  }

  private rewrite(error: unknown): unknown {
    if (!(error instanceof PlatformApiError) || error.status === 0)
      return error;
    const body = (error.body ?? {}) as LinkedInErrorBody;
    const detail = body.message ?? body.error_description ?? '';
    const status = error.status;
    if (status === 401)
      return new PlatformApiError(RECONNECT, 401, false, body);
    if (status === 403) {
      return new PlatformApiError(
        'LinkedIn didn’t allow this. Reconnect the account and approve every permission.',
        403,
        false,
        body,
      );
    }
    if (status === 429) {
      return new PlatformApiError(
        'LinkedIn is limiting how often Aby Socials can post or read right now. Members can post up to 150 times a day. Trying again later.',
        429,
        true,
        body,
        { retryAfterMs: error.retryAfterMs },
      );
    }
    // LinkedIn answers 422 for a repeat of a recent post; not an access problem.
    if (/duplicate/i.test(detail)) {
      return new PlatformApiError(
        'LinkedIn rejected this as a duplicate of a recent post from this account. Change the text and try again.',
        409,
        false,
        body,
      );
    }
    return new PlatformApiError(
      detail
        ? `LinkedIn refused this: ${detail}`
        : 'LinkedIn refused this. Try again, or reconnect the account if it keeps happening.',
      status,
      status >= 500,
      body,
    );
  }

  private key(sessionId: string): string {
    return `${this.config.platform}:${sessionId}`;
  }

  private app() {
    const { clientId, clientSecret, redirectUri, envPrefix } = this.config;
    if (!clientId || !clientSecret || !redirectUri) {
      throw new PlatformApiError(
        'LinkedIn isn’t available yet. Ask whoever runs Aby Socials to finish setting it up.',
        503,
        false,
        {
          missing: `${envPrefix}_CLIENT_ID, ${envPrefix}_CLIENT_SECRET, ${envPrefix}_REDIRECT_URI`,
        },
      );
    }
    return { clientId, clientSecret, redirectUri };
  }
}
