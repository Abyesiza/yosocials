import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PlatformApiError,
  requestJson,
  requestWithHeaders,
  type RequestOptions,
} from '../../../../common/http/http-client.js';
import { Platform } from '../../../../common/enums/platform.enum.js';
import type { EnvironmentVariables } from '../../../../config/env.validation.js';
import type { ProviderSessionStore } from '../../interfaces/provider-session-store.interface.js';
import { ProviderSessionsService } from '../../sessions/provider-sessions.service.js';
import type {
  GoogleTokenResponse,
  YouTubeChannel,
  YouTubeErrorBody,
  YouTubeList,
} from './youtube.types.js';

export const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
export const YOUTUBE_UPLOAD = 'https://www.googleapis.com/upload/youtube/v3';
const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
/** Google access tokens last an hour; refresh a little before. */
const REFRESH_MARGIN_MS = 5 * 60_000;

/** OAuth tokens for one channel, kept encrypted in the session store. */
interface YouTubeTokens {
  accessToken: string;
  expiresAt: number;
  refreshToken: string | null;
  scope: string;
}

const RECONNECT =
  'Your YouTube connection has expired or was removed. Reconnect the account to keep posting.';
const NO_CHANNEL =
  'This Google account doesn’t have a YouTube channel yet. Create one on youtube.com, then connect again.';

type CallInit = Pick<RequestOptions, 'method' | 'json' | 'query' | 'timeoutMs'>;

/**
 * YouTube Data API client: Google's OAuth handshake (PKCE, offline access),
 * per-channel tokens refreshed under a lock, and calls with YouTube's
 * errors turned into PlatformApiErrors people can act on.
 */
@Injectable()
export class YouTubeApi {
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  private readonly redirectUri?: string;
  private readonly scopes: string;
  readonly apiKey?: string;

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly sessions: ProviderSessionsService,
  ) {
    this.clientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
    this.clientSecret = config.get('GOOGLE_CLIENT_SECRET', { infer: true });
    this.redirectUri = config.get('YOUTUBE_REDIRECT_URI', { infer: true });
    this.scopes = config.get('YOUTUBE_SCOPES', { infer: true });
    this.apiKey = config.get('GOOGLE_API_KEY', { infer: true }) || undefined;
  }

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret && this.redirectUri);
  }

  authorizeUrl(state: string, codeVerifier: string): string {
    const { clientId, redirectUri } = this.app();
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: this.scopes,
      state,
      code_challenge: createHash('sha256')
        .update(codeVerifier)
        .digest('base64url'),
      code_challenge_method: 'S256',
      // A refresh token, so posts can go out while nobody is signed in.
      access_type: 'offline',
      // Google only sends a refresh token on consent; ask every time so reconnecting gets a new one.
      prompt: 'consent',
      include_granted_scopes: 'true',
    }).toString();
    return url.toString();
  }

  /** Trades the authorization code for tokens and stores them. Returns the channel id. */
  async exchangeCode(code: string, codeVerifier: string): Promise<string> {
    const res = await this.tokenCall({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.app().redirectUri,
      code_verifier: codeVerifier,
    });
    const channel = await this.channelWith(res.access_token);
    await this.store(channel.id, res);
    return channel.id;
  }

  /** The signed-in user's own channel, with the given parts. */
  async myChannel(
    channelId: string,
    parts = 'snippet',
  ): Promise<YouTubeChannel> {
    const { accessToken } = await this.tokens(channelId);
    return this.channelWith(accessToken, parts);
  }

  async grantedScopes(channelId: string): Promise<Set<string>> {
    return new Set((await this.tokens(channelId)).scope.split(/\s+/));
  }

  /** The channel's access token, for the resumable upload. */
  async accessToken(channelId: string): Promise<string> {
    return (await this.tokens(channelId)).accessToken;
  }

  /** Calls a Data API endpoint as this channel. */
  async call<T>(
    channelId: string,
    path: string,
    init: CallInit = {},
  ): Promise<{ body: T; headers: Headers }> {
    const { accessToken } = await this.tokens(channelId);
    return this.send<T>(accessToken, `${YOUTUBE_API}${path}`, init);
  }

  /** Public data with the app's API key, no account needed. */
  async publicCall<T>(path: string, query: Record<string, string>): Promise<T> {
    if (!this.apiKey) throw new Error('GOOGLE_API_KEY is not set');
    try {
      return await requestJson<T>(`${YOUTUBE_API}${path}`, {
        query: { ...query, key: this.apiKey },
        timeoutMs: 5_000,
      });
    } catch (error) {
      throw this.rewrite(error);
    }
  }

  /** Revokes Google's grant and forgets the tokens. */
  async forget(channelId: string): Promise<void> {
    const key = this.key(channelId);
    const tokens = await this.sessions.load<YouTubeTokens>(key);
    const token = tokens?.refreshToken ?? tokens?.accessToken;
    if (token) {
      // Best effort: the grant may already be gone, and disconnecting must still work.
      await requestJson(REVOKE_URL, { form: { token } }).catch(() => undefined);
    }
    await this.sessions.remove(key);
  }

  /** Turns a failed call into a message about YouTube, for the uploader too. */
  rewrite(error: unknown): unknown {
    if (!(error instanceof PlatformApiError) || error.status === 0)
      return error;
    const body = (error.body ?? {}) as YouTubeErrorBody;
    const detail = typeof body.error === 'object' ? body.error : undefined;
    const reason = detail?.errors?.[0]?.reason ?? '';
    const message = detail?.message ?? body.error_description ?? '';
    const status = error.status;

    if (reason === 'youtubeSignupRequired')
      return new PlatformApiError(NO_CHANNEL, 403, false, body);
    if (status === 401 || body.error === 'invalid_grant')
      return new PlatformApiError(RECONNECT, 401, false, body);
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
      return new PlatformApiError(
        'Aby Socials has reached YouTube’s daily limit for all its users. We’ll try again after it resets at midnight Pacific Time.',
        429,
        true,
        body,
        { retryAfterMs: msUntilPacificMidnight() },
      );
    }
    if (reason === 'uploadLimitExceeded') {
      return new PlatformApiError(
        'This channel has reached YouTube’s upload limit for today. Try again tomorrow.',
        429,
        true,
        body,
        { retryAfterMs: 24 * 3_600_000, dailyLimitReached: true },
      );
    }
    if (status === 429 || reason === 'rateLimitExceeded') {
      return new PlatformApiError(
        'YouTube is limiting how fast Aby Socials can send requests. Trying again shortly.',
        429,
        true,
        body,
        { retryAfterMs: error.retryAfterMs },
      );
    }
    if (status === 403) {
      return new PlatformApiError(
        'YouTube didn’t allow this. Reconnect the account and approve every permission.',
        403,
        false,
        body,
      );
    }
    return new PlatformApiError(
      message
        ? `YouTube refused this: ${message}`
        : 'YouTube refused this. Try again, or reconnect the account if it keeps happening.',
      status,
      status >= 500,
      body,
    );
  }

  private async channelWith(
    accessToken: string,
    parts = 'snippet',
  ): Promise<YouTubeChannel> {
    const { body } = await this.send<YouTubeList<YouTubeChannel>>(
      accessToken,
      `${YOUTUBE_API}/channels`,
      { query: { part: parts, mine: 'true' } },
    );
    const channel = body.items?.[0];
    if (!channel) throw new PlatformApiError(NO_CHANNEL, 403, false, body);
    return channel;
  }

  private async send<T>(
    accessToken: string,
    url: string,
    init: CallInit,
  ): Promise<{ body: T; headers: Headers }> {
    try {
      return await requestWithHeaders<T>(url, {
        ...init,
        headers: { authorization: `Bearer ${accessToken}` },
        timeoutMs: init.timeoutMs ?? 30_000,
      });
    } catch (error) {
      throw this.rewrite(error);
    }
  }

  private async tokens(channelId: string): Promise<YouTubeTokens> {
    const key = this.key(channelId);
    const tokens = await this.sessions.load<YouTubeTokens>(key);
    if (!tokens) throw new PlatformApiError(RECONNECT, 401, false);
    if (this.fresh(tokens)) return tokens;
    if (!tokens.refreshToken) throw new PlatformApiError(RECONNECT, 401, false);

    return this.sessions.withLock(key, async (locked) => {
      // Another process may have refreshed while we waited for the lock.
      const current = await locked.load<YouTubeTokens>(key);
      if (!current?.refreshToken)
        throw new PlatformApiError(RECONNECT, 401, false);
      if (this.fresh(current)) return current;
      const res = await this.tokenCall({
        grant_type: 'refresh_token',
        refresh_token: current.refreshToken,
      }).catch((error: unknown) => {
        if (error instanceof PlatformApiError && !error.retryable)
          throw new PlatformApiError(RECONNECT, 401, false);
        throw error;
      });
      return this.store(channelId, res, current, locked);
    });
  }

  private fresh(tokens: YouTubeTokens): boolean {
    return tokens.expiresAt - REFRESH_MARGIN_MS > Date.now();
  }

  private async tokenCall(
    form: Record<string, string>,
  ): Promise<GoogleTokenResponse> {
    const { clientId, clientSecret } = this.app();
    let res: GoogleTokenResponse;
    try {
      res = await requestJson<GoogleTokenResponse>(TOKEN_URL, {
        form: { ...form, client_id: clientId, client_secret: clientSecret },
      });
    } catch (error) {
      throw this.rewrite(error);
    }
    if (!res?.access_token) {
      throw new PlatformApiError(
        'Google didn’t accept the sign-in. Try connecting again.',
        400,
        false,
      );
    }
    return res;
  }

  private async store(
    channelId: string,
    res: GoogleTokenResponse,
    previous: YouTubeTokens | null = null,
    sessions: ProviderSessionStore = this.sessions,
  ): Promise<YouTubeTokens> {
    const tokens: YouTubeTokens = {
      accessToken: res.access_token,
      expiresAt: Date.now() + res.expires_in * 1000,
      // A refresh doesn't send the refresh token again.
      refreshToken: res.refresh_token ?? previous?.refreshToken ?? null,
      scope: res.scope ?? previous?.scope ?? '',
    };
    await sessions.save(this.key(channelId), Platform.YouTube, tokens);
    return tokens;
  }

  private key(channelId: string): string {
    return `youtube:${channelId}`;
  }

  private app() {
    if (!this.clientId || !this.clientSecret || !this.redirectUri) {
      throw new PlatformApiError(
        'YouTube isn’t available yet. Ask whoever runs Aby Socials to finish setting it up.',
        503,
        false,
        {
          missing:
            'GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, YOUTUBE_REDIRECT_URI',
        },
      );
    }
    return {
      clientId: this.clientId,
      clientSecret: this.clientSecret,
      redirectUri: this.redirectUri,
    };
  }
}

/** YouTube's daily quota resets at midnight Pacific Time. */
export function msUntilPacificMidnight(now = new Date()): number {
  const pacific = new Date(
    now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }),
  );
  const next = new Date(pacific);
  next.setHours(24, 5, 0, 0);
  return next.getTime() - pacific.getTime();
}
