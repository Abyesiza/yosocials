import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PlatformApiError,
  requestJson,
} from '../../../../common/http/http-client.js';
import { Platform } from '../../../../common/enums/platform.enum.js';
import type { EnvironmentVariables } from '../../../../config/env.validation.js';
import { ProviderSessionsService } from '../../sessions/provider-sessions.service.js';
import type {
  TikTokClientToken,
  TikTokEnvelope,
  TikTokTokenResponse,
} from './tiktok.types.js';

const API = 'https://open.tiktokapis.com';
const AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
/** Refresh this long before the 24-hour access token runs out. */
const REFRESH_MARGIN_MS = 5 * 60_000;
/** Webhooks older than this are treated as replays. */
const WEBHOOK_TOLERANCE_MS = 5 * 60_000;

/** OAuth tokens for one TikTok user, kept encrypted in the session store. */
interface TikTokTokens {
  accessToken: string;
  refreshToken: string;
  scope: string;
  expiresAt: number;
  refreshExpiresAt: number;
}

/** What TikTok's error codes mean for the person posting. */
const FRIENDLY: Record<string, string> = {
  access_token_invalid:
    'Your TikTok connection has expired. Reconnect the account to keep posting.',
  scope_not_authorized:
    'This TikTok account didn’t allow the permission needed. Reconnect it and allow every permission.',
  spam_risk_too_many_posts:
    'This TikTok account has reached its daily posting limit. Try again later.',
  spam_risk_user_banned_from_posting:
    'TikTok isn’t letting this account post right now.',
  reached_active_user_cap:
    'TikTok’s daily limit of creators posting through Aby Socials was reached. Try again tomorrow.',
  unaudited_client_can_only_post_to_private_accounts:
    'Until TikTok audits Aby Socials, direct posts only work from private TikTok accounts. In the TikTok app, turn on Settings and privacy → Privacy → Private account and post again, or send the post to the TikTok inbox instead.',
  url_ownership_unverified:
    'TikTok couldn’t confirm where the media is stored. Ask whoever runs Aby Socials to verify the media domain with TikTok.',
  privacy_level_option_mismatch:
    'That privacy setting isn’t available for this account. Pick one from the list.',
  rate_limit_exceeded:
    'TikTok is limiting how often Aby Socials can post or read right now. We’ll try again shortly.',
  spam_risk_too_many_pending_share:
    'This TikTok account already has 5 drafts waiting in its inbox from the last 24 hours. Post or delete them in the TikTok app, or post directly instead.',
  app_version_check_failed:
    'Photo drafts need TikTok app version 31.8 or later. Update the TikTok app, or post the photos directly.',
  collab_publish_denied:
    'TikTok didn’t allow this collab. The account may have used its collabs for this month, or an invited username isn’t valid. Check the invitees and try again.',
  permission_denied:
    'TikTok didn’t allow that for this account. The post may no longer be visible to it, or one of the creators blocked the other.',
  state_conflict:
    'That collab invitation has already been answered or left, so it can’t be changed.',
  client_not_authorized:
    'TikTok hasn’t enabled this feature for Aby Socials yet.',
};

const STATUS_OF: Record<string, number> = {
  access_token_invalid: 401,
  scope_not_authorized: 403,
  rate_limit_exceeded: 429,
  // TikTok answers 403, but the account is fine: these are daily caps, not lost access.
  spam_risk_too_many_posts: 429,
  reached_active_user_cap: 429,
};

/**
 * TikTok API v2 client: the OAuth handshake, per-user tokens that refresh
 * themselves, and `{ data, error }` envelopes turned into PlatformApiErrors.
 */
@Injectable()
export class TikTokApi {
  private readonly clientKey?: string;
  private readonly clientSecret?: string;
  private readonly redirectUri?: string;
  private readonly scopes: string;
  /** False until TikTok audits the app: Direct Posts must then be private. */
  directPostAudited: boolean;
  private clientToken?: { value: string; expiresAt: number };

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly sessions: ProviderSessionsService,
  ) {
    this.clientKey = config.get('TIKTOK_CLIENT_KEY', { infer: true });
    this.clientSecret = config.get('TIKTOK_CLIENT_SECRET', { infer: true });
    this.redirectUri = config.get('TIKTOK_REDIRECT_URI', { infer: true });
    this.scopes = config.get('TIKTOK_SCOPES', { infer: true });
    this.directPostAudited = config.get('TIKTOK_DIRECT_POST_AUDITED', {
      infer: true,
    });
  }

  isConfigured(): boolean {
    return Boolean(this.clientKey && this.clientSecret && this.redirectUri);
  }

  authorizeUrl(state: string): string {
    const { clientKey, redirectUri } = this.app();
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_key: clientKey,
      scope: this.scopes,
      response_type: 'code',
      redirect_uri: redirectUri,
      state,
      // Always show the consent screen, so creators see exactly what they grant.
      disable_auto_auth: '1',
    }).toString();
    return url.toString();
  }

  /** Trades the authorization code for tokens and stores them. Returns the user's open id. */
  async exchangeCode(code: string): Promise<string> {
    const { clientKey, clientSecret, redirectUri } = this.app();
    const res = await this.tokenCall({
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });
    await this.store(res);
    return res.open_id;
  }

  async grantedScopes(openId: string): Promise<Set<string>> {
    return new Set((await this.tokens(openId)).scope.split(','));
  }

  /** Calls the API as this user and unwraps the envelope. */
  async call<T>(
    openId: string,
    path: string,
    init: {
      json?: unknown;
      query?: Record<string, string>;
      bigIntsAsStrings?: boolean;
    } = {},
  ): Promise<T> {
    const { accessToken } = await this.tokens(openId);
    let body: TikTokEnvelope<T>;
    try {
      body = await requestJson<TikTokEnvelope<T>>(`${API}${path}`, {
        method: init.json === undefined ? 'GET' : 'POST',
        headers: { authorization: `Bearer ${accessToken}` },
        json: init.json,
        query: init.query,
        bigIntsAsStrings: init.bigIntsAsStrings,
        timeoutMs: 30_000,
      });
    } catch (error) {
      throw this.rewrite(error);
    }
    if (body.error && body.error.code !== 'ok') {
      throw this.toError(body.error.code, body.error.message, 400);
    }
    return body.data as T;
  }

  /** Calls an app-level endpoint (Commercial Music Library) with the client access token. */
  async callAsApp<T>(
    path: string,
    query: Record<string, string> = {},
  ): Promise<T> {
    const token = await this.appToken();
    let body: TikTokEnvelope<T>;
    try {
      body = await requestJson<TikTokEnvelope<T>>(`${API}${path}`, {
        headers: { authorization: `Bearer ${token}` },
        query,
        bigIntsAsStrings: true,
        timeoutMs: 30_000,
      });
    } catch (error) {
      // An expired token is answered with 401: drop it so the next call gets a new one.
      if (error instanceof PlatformApiError && error.status === 401) {
        this.clientToken = undefined;
      }
      throw this.rewrite(error);
    }
    if (body.error && body.error.code !== 'ok') {
      throw this.toError(body.error.code, body.error.message, 400);
    }
    return body.data as T;
  }

  /**
   * Checks a webhook's `TikTok-Signature` (`t=<unix seconds>,s=<hex>`): an
   * HMAC-SHA256 of `${t}.${rawBody}` keyed with the client secret.
   */
  verifyWebhook(
    rawBody: Buffer | undefined,
    header: string | undefined,
    now = Date.now(),
  ): boolean {
    if (!rawBody || !header || !this.clientSecret) return false;
    const parts = Object.fromEntries(
      header.split(',').map((part) => {
        const at = part.indexOf('=');
        return [part.slice(0, at).trim(), part.slice(at + 1).trim()];
      }),
    );
    const timestamp = Number(parts.t);
    if (!parts.s || !Number.isFinite(timestamp)) return false;
    if (Math.abs(now - timestamp * 1000) > WEBHOOK_TOLERANCE_MS) return false;
    const expected = createHmac('sha256', this.clientSecret)
      .update(`${parts.t}.`)
      .update(rawBody)
      .digest();
    const given = Buffer.from(parts.s, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  isOwnClientKey(clientKey: string): boolean {
    return Boolean(this.clientKey) && clientKey === this.clientKey;
  }

  /** Revokes the user's tokens on TikTok and forgets them. Best effort. */
  async revoke(openId: string): Promise<void> {
    const tokens = await this.sessions.load<TikTokTokens>(this.key(openId));
    await this.sessions.remove(this.key(openId));
    if (!tokens || !this.isConfigured()) return;
    const { clientKey, clientSecret } = this.app();
    await requestJson(`${API}/v2/oauth/revoke/`, {
      form: {
        client_key: clientKey,
        client_secret: clientSecret,
        token: tokens.accessToken,
      },
    }).catch(() => undefined);
  }

  private async tokens(openId: string): Promise<TikTokTokens> {
    const tokens = await this.sessions.load<TikTokTokens>(this.key(openId));
    if (!tokens || tokens.refreshExpiresAt < Date.now()) {
      throw new PlatformApiError(FRIENDLY.access_token_invalid, 401, false);
    }
    if (tokens.expiresAt - REFRESH_MARGIN_MS > Date.now()) return tokens;

    const { clientKey, clientSecret } = this.app();
    const res = await this.tokenCall({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
    }).catch((error: unknown) => {
      if (error instanceof PlatformApiError && !error.retryable) {
        throw new PlatformApiError(FRIENDLY.access_token_invalid, 401, false);
      }
      throw error;
    });
    return this.store(res);
  }

  private async appToken(): Promise<string> {
    if (
      this.clientToken &&
      this.clientToken.expiresAt - REFRESH_MARGIN_MS > Date.now()
    ) {
      return this.clientToken.value;
    }
    const { clientKey, clientSecret } = this.app();
    const res = await requestJson<TikTokClientToken>(`${API}/v2/oauth/token/`, {
      form: {
        client_key: clientKey,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
      },
    });
    if (res.error || !res.access_token) {
      throw new PlatformApiError(
        'TikTok didn’t let Aby Socials sign in as an app. Try again in a moment.',
        502,
        true,
        { error: res.error },
      );
    }
    this.clientToken = {
      value: res.access_token,
      expiresAt: Date.now() + res.expires_in * 1000,
    };
    return res.access_token;
  }

  private async tokenCall(
    form: Record<string, string>,
  ): Promise<TikTokTokenResponse> {
    const res = await requestJson<TikTokTokenResponse>(
      `${API}/v2/oauth/token/`,
      { form },
    );
    // TikTok can answer 200 with an error body.
    if (res.error || !res.access_token) {
      throw new PlatformApiError(
        res.error_description || 'The sign-in didn’t finish. Start again.',
        400,
        false,
        { error: res.error },
      );
    }
    return res;
  }

  private async store(res: TikTokTokenResponse): Promise<TikTokTokens> {
    const now = Date.now();
    const tokens: TikTokTokens = {
      accessToken: res.access_token,
      refreshToken: res.refresh_token,
      scope: res.scope,
      expiresAt: now + res.expires_in * 1000,
      refreshExpiresAt: now + res.refresh_expires_in * 1000,
    };
    await this.sessions.save(this.key(res.open_id), Platform.TikTok, tokens);
    return tokens;
  }

  private rewrite(error: unknown): unknown {
    if (!(error instanceof PlatformApiError)) return error;
    const code = (error.body as TikTokEnvelope<unknown> | undefined)?.error
      ?.code;
    return code
      ? this.toError(code, error.message, error.status, error.retryAfterMs)
      : error;
  }

  private toError(
    code: string,
    message: string,
    status: number,
    retryAfterMs?: number,
  ) {
    const finalStatus = STATUS_OF[code] ?? status;
    return new PlatformApiError(
      FRIENDLY[code] ??
        (message ||
          'TikTok couldn’t complete the request. Try again in a moment.'),
      finalStatus,
      finalStatus === 429 || finalStatus >= 500,
      { code },
      {
        retryAfterMs,
        dailyLimitReached:
          code === 'spam_risk_too_many_posts' ||
          code === 'reached_active_user_cap',
      },
    );
  }

  private key(openId: string): string {
    return `tiktok:${openId}`;
  }

  private app() {
    if (!this.clientKey || !this.clientSecret || !this.redirectUri) {
      throw new PlatformApiError(
        'TikTok isn’t available yet. Ask whoever runs Aby Socials to finish setting it up.',
        503,
        false,
        {
          missing: [
            'TIKTOK_CLIENT_KEY',
            'TIKTOK_CLIENT_SECRET',
            'TIKTOK_REDIRECT_URI',
          ],
        },
      );
    }
    return {
      clientKey: this.clientKey,
      clientSecret: this.clientSecret,
      redirectUri: this.redirectUri,
    };
  }
}
