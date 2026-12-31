import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwksClient, JwtError, JwtVerifier } from '@nestjs/authentication';
import { CryptoService } from '../../../common/crypto/crypto.service.js';
import { requestJson } from '../../../common/http/http-client.js';
import type { EnvironmentVariables } from '../../../config/env.validation.js';

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
/** Google documents both spellings for `iss`. */
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const TTL_MS = 10 * 60_000;
const PURPOSE = 'google-login';
const LINK_PURPOSE = 'google-link';

/** What travels, encrypted, between the redirect to Google and the callback. */
interface LinkTicket {
  p: typeof LINK_PURPOSE;
  u: string;
  g: string;
  e: number;
}

interface Transaction {
  p: typeof PURPOSE;
  /** state */
  s: string;
  /** nonce */
  n: string;
  /** PKCE code verifier */
  v: string;
  /** expires at, epoch ms */
  e: number;
  /** Set when a logged-in user is adding Google to their account. */
  l?: string;
}

export interface GoogleStart {
  url: string;
  state: string;
  /** Opaque; the web app keeps it in an httpOnly cookie and sends it back with the code. */
  transaction: string;
}

export interface GoogleCallback {
  code: string;
  state: string;
  transaction: string;
  iss?: string;
}

/** A Google account whose email Google has verified. */
export interface GoogleIdentity {
  subject: string;
  email: string;
  name: string;
}

const START_AGAIN =
  'This Google sign-in took too long or was started in another browser. Try again.';
const REFUSED = 'Google didn’t accept the sign-in. Try again.';

/**
 * "Continue with Google" for Aby Socials accounts: OpenID Connect with PKCE
 * and a nonce. The API stays stateless: the transaction is encrypted into a
 * value the web app holds, and the ID token is checked against Google's keys.
 */
@Injectable()
export class GoogleSignInService {
  private readonly logger = new Logger(GoogleSignInService.name);
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  private readonly redirectUri?: string;
  private readonly verifiers: JwtVerifier[] = [];

  constructor(
    config: ConfigService<EnvironmentVariables, true>,
    private readonly crypto: CryptoService,
  ) {
    this.clientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
    this.clientSecret = config.get('GOOGLE_CLIENT_SECRET', { infer: true });
    this.redirectUri = config.get('GOOGLE_LOGIN_REDIRECT_URI', { infer: true });
    if (this.clientId) {
      const jwks = new JwksClient(JWKS_URL);
      this.verifiers = ISSUERS.map(
        (issuer) =>
          new JwtVerifier({
            jwks,
            issuer,
            audience: this.clientId!,
            clockTolerance: '30s',
            required: ['exp', 'iat', 'sub'],
          }),
      );
    }
  }

  isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret && this.redirectUri);
  }

  /** The Google URL to send the browser to. `linkUserId` adds Google to that account instead of logging in. */
  start(linkUserId?: string): GoogleStart {
    const { clientId, redirectUri } = this.app();
    const tx: Transaction = {
      p: PURPOSE,
      s: token(),
      n: token(),
      v: token(),
      e: Date.now() + TTL_MS,
      ...(linkUserId && { l: linkUserId }),
    };
    const url = new URL(AUTHORIZE_URL);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'openid email profile',
      state: tx.s,
      nonce: tx.n,
      code_challenge: createHash('sha256').update(tx.v).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return {
      url: url.toString(),
      state: tx.s,
      transaction: this.crypto.encryptJson(tx),
    };
  }

  /** Trades the code for an ID token and returns the verified Google account. */
  async finish(
    input: GoogleCallback,
    linkUserId?: string,
  ): Promise<GoogleIdentity> {
    const { clientId, clientSecret, redirectUri } = this.app();
    const tx = this.open(input.transaction);
    if (!tx || !same(tx.s, input.state) || tx.e < Date.now()) {
      throw new BadRequestException(START_AGAIN);
    }
    // A login can't be finished as a link, or a link as another user's.
    if ((tx.l ?? null) !== (linkUserId ?? null)) {
      throw new BadRequestException(START_AGAIN);
    }
    if (input.iss !== undefined && !ISSUERS.includes(input.iss)) {
      throw new BadRequestException(REFUSED);
    }

    let idToken: string | undefined;
    try {
      ({ id_token: idToken } = await requestJson<{ id_token?: string }>(
        TOKEN_URL,
        {
          form: {
            grant_type: 'authorization_code',
            code: input.code,
            redirect_uri: redirectUri,
            code_verifier: tx.v,
            client_id: clientId,
            client_secret: clientSecret,
          },
        },
      ));
    } catch (error) {
      this.logger.warn(`Google token exchange failed: ${String(error)}`);
      throw new BadRequestException(REFUSED);
    }
    if (!idToken) throw new BadRequestException(REFUSED);

    const claims = await this.verify(idToken);
    if (claims.nonce !== tx.n) throw new BadRequestException(REFUSED);

    const email = typeof claims.email === 'string' ? claims.email : '';
    if (!email || claims.email_verified !== true) {
      throw new BadRequestException(
        'Google hasn’t confirmed the email address on this account, so we can’t use it to log in. Confirm it with Google, or sign up with your email and a password.',
      );
    }
    const name =
      typeof claims.name === 'string' && claims.name.trim()
        ? claims.name.trim()
        : email.split('@')[0]!;
    return {
      subject: String(claims.sub),
      email,
      name: name.slice(0, 120),
    };
  }

  private async verify(idToken: string): Promise<Record<string, unknown>> {
    let first: unknown;
    for (const verifier of this.verifiers) {
      try {
        return (await verifier.verify(idToken)) as Record<string, unknown>;
      } catch (error) {
        if (!(error instanceof JwtError)) throw error;
        first ??= error;
        if (error.message !== 'unexpected issuer') break;
      }
    }
    this.logger.warn(`Google ID token refused: ${String(first)}`);
    throw new BadRequestException(REFUSED);
  }

  /** Seals a Google account to the password account using its email, so the owner can confirm with their password. */
  sealLink(userId: string, subject: string): string {
    const ticket: LinkTicket = {
      p: LINK_PURPOSE,
      u: userId,
      g: subject,
      e: Date.now() + TTL_MS,
    };
    return this.crypto.encryptJson(ticket);
  }

  openLink(value: string): { userId: string; subject: string } {
    let ticket: LinkTicket | null = null;
    try {
      ticket = this.crypto.decryptJson<LinkTicket>(value);
    } catch {
      ticket = null;
    }
    if (ticket?.p !== LINK_PURPOSE || ticket.e < Date.now()) {
      throw new BadRequestException(
        'This step took too long. Choose Continue with Google again.',
      );
    }
    return { userId: ticket.u, subject: ticket.g };
  }

  private open(value: string): Transaction | null {
    try {
      const tx = this.crypto.decryptJson<Transaction>(value);
      return tx?.p === PURPOSE ? tx : null;
    } catch {
      return null;
    }
  }

  private app(): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  } {
    if (!this.clientId || !this.clientSecret || !this.redirectUri) {
      throw new ServiceUnavailableException(
        'Continue with Google isn’t available right now. Log in with your email and password.',
      );
    }
    return {
      clientId: this.clientId,
      clientSecret: this.clientSecret,
      redirectUri: this.redirectUri,
    };
  }
}

const token = () => randomBytes(32).toString('base64url');

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
