import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Platform } from '../../../../common/enums/platform.enum.js';
import {
  PlatformApiError,
  requestJson,
  type RequestOptions,
} from '../../../../common/http/http-client.js';
import type { EnvironmentVariables } from '../../../../config/env.validation.js';
import type { ProviderSessionStore } from '../../interfaces/provider-session-store.interface.js';
import { ProviderSessionsService } from '../../sessions/provider-sessions.service.js';
import type {
  InstagramUser,
  MetaDebugToken,
  MetaErrorBody,
  MetaPage,
  MetaPaged,
  MetaTokenResponse,
} from './instagram.types.js';

export const GRAPH_HOST = 'graph.facebook.com';
const DIALOG_HOST = 'www.facebook.com';

/**
 * What we keep for one Instagram account, encrypted in the session store.
 * Either token doesn't expire, so scheduled posts keep working until the
 * person removes access:
 * - Unified Login (a configuration with a system-user token): the business
 *   integration system user token itself, in `accessToken`.
 * - A user-token configuration: the Page token of the linked Facebook Page,
 *   made from a long-lived user token.
 */
export interface InstagramSession {
  accessToken?: string;
  pageId?: string;
  pageAccessToken?: string;
  /** Permissions the person granted, from `/debug_token`. */
  scopes: string[];
}

/** Permissions whose granted assets are the Instagram accounts the person chose. */
const ACCOUNT_SCOPES = new Set([
  'instagram_basic',
  'instagram_content_publish',
]);

/** One Instagram account's Graph calls, with its token already loaded. */
export interface GraphAccount {
  igUserId: string;
  call<T>(path: string, init?: CallInit): Promise<T>;
}

const RECONNECT =
  'Your Instagram connection has expired or was removed. Reconnect the account to keep posting.';

/** Graph error codes for rate limits (app, user, Page, Instagram business use case). */
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80002]);
/** Error subcode for the 100-posts-per-24-hours publishing limit. */
const PUBLISH_LIMIT_SUBCODE = 2207042;

export type CallInit = Pick<
  RequestOptions,
  'method' | 'query' | 'form' | 'timeoutMs'
>;

/**
 * Graph API client for Instagram professional accounts: the Facebook Login
 * for Business handshake (Unified Login or Page-linked), per-account tokens,
 * and calls with Meta's errors turned into PlatformApiErrors.
 */
@Injectable()
export class InstagramApi {
  private readonly appId?: string;
  private readonly appSecret?: string;
  private readonly redirectUri?: string;
  private readonly scopes: string;
  private readonly configId?: string;
  private readonly version: string;

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly sessions: ProviderSessionsService,
  ) {
    this.appId = config.get('META_APP_ID', { infer: true });
    this.appSecret = config.get('META_APP_SECRET', { infer: true });
    this.redirectUri = config.get('INSTAGRAM_REDIRECT_URI', { infer: true });
    this.scopes = config.get('INSTAGRAM_SCOPES', { infer: true });
    this.configId = config.get('INSTAGRAM_CONFIG_ID', { infer: true });
    this.version = config.get('META_GRAPH_API_VERSION', { infer: true });
  }

  isConfigured(): boolean {
    return Boolean(this.appId && this.appSecret && this.redirectUri);
  }

  authorizeUrl(state: string): string {
    const { appId, redirectUri } = this.app();
    const url = new URL(`https://${DIALOG_HOST}/${this.version}/dialog/oauth`);
    url.search = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      state,
      response_type: 'code',
      // System-user token configurations need the code grant, and Meta only
      // honours response_type=code for them with this override.
      ...(this.configId
        ? { config_id: this.configId, override_default_response_type: 'true' }
        : { scope: this.scopes }),
    }).toString();
    return url.toString();
  }

  /**
   * Trades the code for a token and stores one session per Instagram account
   * it can publish to. Returns the Instagram user ids.
   *
   * A system-user token (Unified Login, where people can sign in with
   * Instagram) doesn't expire and lists the chosen Instagram accounts in
   * `granular_scopes`, so no Facebook Page is needed. A user token is made
   * long-lived and swapped for the token of the Page linked to Instagram.
   */
  async exchangeCode(code: string): Promise<string[]> {
    const { appId, appSecret, redirectUri } = this.app();
    const first = await this.token({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code,
    });
    const info = await this.debugToken(first.access_token);
    const scopes = info.scopes ?? [];
    if (!scopes.includes('instagram_content_publish')) {
      throw new PlatformApiError(
        'Instagram didn’t give Aby Socials permission to post. Connect again and keep every permission switched on.',
        403,
        false,
      );
    }

    if (info.type !== 'USER') {
      const igUserIds = [
        ...new Set(
          (info.granular_scopes ?? [])
            .filter((g) => ACCOUNT_SCOPES.has(g.scope))
            .flatMap((g) => g.target_ids ?? []),
        ),
      ];
      if (igUserIds.length === 0) throw noAccount();
      for (const igUserId of igUserIds) {
        await this.sessions.save(this.key(igUserId), Platform.Instagram, {
          accessToken: first.access_token,
          scopes,
        } satisfies InstagramSession);
      }
      return igUserIds;
    }

    const long = await this.token({
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: first.access_token,
    });
    const pages = await this.get<MetaPaged<MetaPage>>(
      long.access_token,
      '/me/accounts',
      {
        fields: 'id,name,access_token,instagram_business_account',
        limit: '100',
      },
    );
    const page = pages.data.find((p) => p.instagram_business_account);
    if (!page) throw noAccount();
    const igUserId = page.instagram_business_account!.id;
    await this.sessions.save(this.key(igUserId), Platform.Instagram, {
      pageId: page.id,
      pageAccessToken: page.access_token,
      scopes,
    } satisfies InstagramSession);
    return [igUserId];
  }

  async user(igUserId: string): Promise<InstagramUser> {
    return this.call<InstagramUser>(igUserId, `/${igUserId}`, {
      query: { fields: 'id,username,name,profile_picture_url' },
    });
  }

  async grantedScopes(igUserId: string): Promise<Set<string>> {
    return new Set((await this.session(igUserId)).scopes);
  }

  /**
   * The account's Page token, loaded once, bound to Graph calls. Use it inside
   * `withLock`, where loading the session again would need a second connection.
   */
  async account(igUserId: string): Promise<GraphAccount> {
    const token = await this.accessToken(igUserId);
    return {
      igUserId,
      call: <T>(path: string, init: CallInit = {}) =>
        this.send<T>(token, path, init),
    };
  }

  /** Calls the Graph API with the account's token. */
  async call<T>(
    igUserId: string,
    path: string,
    init: CallInit = {},
  ): Promise<T> {
    return this.send<T>(await this.accessToken(igUserId), path, init);
  }

  /** Runs `fn` holding a lock on `key`, with a store on the locked transaction. */
  withLock<T>(
    key: string,
    fn: (store: ProviderSessionStore) => Promise<T>,
  ): Promise<T> {
    return this.sessions.withLock(key, fn);
  }

  /** Forgets the account's token. Revoking at Meta would remove every account the person shared. */
  async forget(igUserId: string): Promise<void> {
    await this.sessions.remove(this.key(igUserId));
  }

  private async accessToken(igUserId: string): Promise<string> {
    const session = await this.session(igUserId);
    const token = session.accessToken ?? session.pageAccessToken;
    if (!token) throw new PlatformApiError(RECONNECT, 401, false);
    return token;
  }

  /** What Meta says about a token: its type, permissions and granted assets. */
  private async debugToken(token: string): Promise<MetaDebugToken['data']> {
    const { appId, appSecret } = this.app();
    const res = await this.get<MetaDebugToken>(
      `${appId}|${appSecret}`,
      '/debug_token',
      { input_token: token },
    );
    return res.data;
  }

  private async session(igUserId: string): Promise<InstagramSession> {
    const session = await this.sessions.load<InstagramSession>(
      this.key(igUserId),
    );
    if (!session) throw new PlatformApiError(RECONNECT, 401, false);
    return session;
  }

  private get<T>(
    token: string,
    path: string,
    query: Record<string, string> = {},
  ): Promise<T> {
    return this.send<T>(token, path, { query });
  }

  private async send<T>(
    token: string,
    path: string,
    init: CallInit,
  ): Promise<T> {
    try {
      return await requestJson<T>(
        `https://${GRAPH_HOST}/${this.version}${path}`,
        {
          ...init,
          headers: { authorization: `Bearer ${token}` },
          timeoutMs: init.timeoutMs ?? 30_000,
        },
      );
    } catch (error) {
      throw rewriteGraphError(error);
    }
  }

  private async token(
    query: Record<string, string>,
  ): Promise<MetaTokenResponse> {
    try {
      const res = await requestJson<MetaTokenResponse>(
        `https://${GRAPH_HOST}/${this.version}/oauth/access_token`,
        { query },
      );
      if (res?.access_token) return res;
    } catch (error) {
      if (error instanceof PlatformApiError && error.retryable) throw error;
    }
    throw new PlatformApiError(
      'Facebook didn’t accept the sign-in. Try connecting Instagram again.',
      400,
      false,
    );
  }

  private key(igUserId: string): string {
    return `instagram:${igUserId}`;
  }

  private app() {
    if (!this.appId || !this.appSecret || !this.redirectUri) {
      throw new PlatformApiError(
        'Instagram isn’t available yet. Ask whoever runs Aby Socials to finish setting it up.',
        503,
        false,
        { missing: 'META_APP_ID, META_APP_SECRET, INSTAGRAM_REDIRECT_URI' },
      );
    }
    return {
      appId: this.appId,
      appSecret: this.appSecret,
      redirectUri: this.redirectUri,
    };
  }
}

function noAccount(): PlatformApiError {
  return new PlatformApiError(
    'We couldn’t find an Instagram professional account in what you shared. Make sure Instagram is a Business or Creator account, then connect again and choose that account.',
    400,
    false,
  );
}

/** Turns a Graph API error into a PlatformApiError with a message people can act on. */
export function rewriteGraphError(error: unknown): unknown {
  if (!(error instanceof PlatformApiError) || error.status === 0) return error;
  const body = (error.body ?? {}) as MetaErrorBody;
  const e = body.error ?? {};
  const code = e.code ?? 0;

  if (code === 190 || error.status === 401) {
    return new PlatformApiError(RECONNECT, 401, false, body);
  }
  if (e.error_subcode === PUBLISH_LIMIT_SUBCODE) {
    return new PlatformApiError(
      'This Instagram account has reached its limit of 100 posts from apps in 24 hours. Try again tomorrow.',
      429,
      false,
      body,
      { dailyLimitReached: true },
    );
  }
  if (RATE_LIMIT_CODES.has(code) || error.status === 429) {
    return new PlatformApiError(
      'Instagram is limiting how often Aby Socials can post or read right now. Trying again later.',
      429,
      true,
      body,
      { retryAfterMs: error.retryAfterMs ?? 15 * 60_000 },
    );
  }
  if (code === 10 || (code >= 200 && code < 300)) {
    return new PlatformApiError(
      'Instagram didn’t allow this. Reconnect the account and keep every permission switched on.',
      403,
      false,
      body,
    );
  }
  const detail = e.error_user_msg ?? e.message ?? '';
  const transient = error.status >= 500 || code === 1 || code === 2;
  return new PlatformApiError(
    detail
      ? `Instagram refused this: ${detail}`
      : 'Instagram refused this. Try again, or reconnect the account if it keeps happening.',
    error.status,
    transient,
    body,
  );
}
