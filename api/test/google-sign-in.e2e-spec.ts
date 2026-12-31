import {
  createHash,
  generateKeyPairSync,
  sign,
  type KeyObject,
} from 'node:crypto';
import { mockFetch, type RecordedRequest } from './support/mock-fetch.js';
import {
  signUp,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './support/test-app.js';

/**
 * Continue with Google: OpenID Connect with PKCE and a nonce, ID tokens
 * checked against Google's key set, first-use sign-up, linking from the
 * profile, and accounts without a password. Google's token endpoint and
 * key set are stubbed; ID tokens are signed with a test RSA key.
 */

const CLIENT_ID = 'google-client-id';
const REDIRECT = 'https://abysocials.test/auth/google/callback';
const KID = 'test-key-1';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });

let t: TestApp;
let calls: RecordedRequest[];
let idToken: (nonce: string) => string | undefined;
let counter = 0;
/** code_challenge → nonce, so the token stub answers with the right ID token. */
const pending = new Map<string, string>();

const b64 = (v: unknown) =>
  Buffer.from(JSON.stringify(v)).toString('base64url');

function jwt(
  claims: Record<string, unknown>,
  key: KeyObject = keys.privateKey,
) {
  const body = `${b64({ alg: 'RS256', kid: KID, typ: 'JWT' })}.${b64(claims)}`;
  return `${body}.${sign('sha256', Buffer.from(body), key).toString('base64url')}`;
}

/** Flips one character in the middle, so the sealed value no longer authenticates. */
const tamper = (v: string) => {
  const i = Math.floor(v.length / 2);
  return `${v.slice(0, i)}${v[i] === 'A' ? 'B' : 'A'}${v.slice(i + 1)}`;
};

function googleAccount(overrides: Record<string, unknown> = {}) {
  const n = ++counter;
  return {
    sub: `1098765432${n}`,
    email: `google${n}-${Date.now()}@gmail.com`,
    email_verified: true,
    name: `Google User ${n}`,
    ...overrides,
  };
}

/** Claims Google would put in the ID token for this login. */
function claimsFor(account: Record<string, unknown>, nonce: string) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    azp: CLIENT_ID,
    iat: now,
    exp: now + 3600,
    nonce,
    ...account,
  };
}

interface Started {
  url: URL;
  state: string;
  transaction: string;
}

async function start(auth?: SignedUp): Promise<Started> {
  const req = auth
    ? t.http.post('/api/me/google/start').set(auth.auth)
    : t.http.post('/api/auth/google/start');
  const res = await req.expect(200);
  const url = new URL(res.body.url);
  pending.set(
    url.searchParams.get('code_challenge')!,
    url.searchParams.get('nonce')!,
  );
  return { ...res.body, url } as Started;
}

/** Starts a login (or a link, with `auth`), "signs in" at Google, and calls back. */
async function login(
  account: Record<string, unknown>,
  opts: {
    auth?: SignedUp;
    expect?: number;
    token?: (nonce: string) => string | undefined;
  } = {},
) {
  const s = await start(opts.auth);
  idToken = opts.token ?? ((nonce) => jwt(claimsFor(account, nonce)));
  const body = {
    code: 'google-auth-code',
    state: s.state,
    transaction: s.transaction,
  };
  const req = opts.auth
    ? t.http.post('/api/me/google').set(opts.auth.auth)
    : t.http.post('/api/auth/google/callback');
  return req.send(body).expect(opts.expect ?? 200);
}

function stub() {
  const jwk = {
    ...keys.publicKey.export({ format: 'jwk' }),
    kid: KID,
    alg: 'RS256',
    use: 'sig',
  };
  const mock = mockFetch({
    'GET www.googleapis.com/oauth2/v3/certs': () => ({ body: { keys: [jwk] } }),
    'POST oauth2.googleapis.com/token': (req) => {
      const challenge = new URLSearchParams(req.body as string).get(
        'code_verifier',
      );
      const nonce = pending.get(
        createHash('sha256')
          .update(challenge ?? '')
          .digest('base64url'),
      );
      const token = nonce ? idToken(nonce) : undefined;
      return token
        ? {
            body: {
              access_token: 'ya29.login',
              id_token: token,
              expires_in: 3599,
              token_type: 'Bearer',
            },
          }
        : { status: 400, body: { error: 'invalid_grant' } };
    },
  });
  calls = mock.calls;
}

const tokenForm = () =>
  new URLSearchParams(
    calls.filter((c) => c.url.host === 'oauth2.googleapis.com').at(-1)!
      .body as string,
  );

beforeAll(async () => {
  t = await startTestApp();
}, 60_000);
beforeEach(() => stub());
afterEach(() => vi.unstubAllGlobals());
afterAll(() => t?.close());

describe('Continue with Google', () => {
  it('tells the web app it is available', async () => {
    const res = await t.http.get('/api/auth/options').expect(200);
    expect(res.body).toEqual({ google: true });
  });

  it('sends people to Google with PKCE, a nonce and only basic scopes', async () => {
    const s = await start();
    expect(`${s.url.origin}${s.url.pathname}`).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    expect(Object.fromEntries(s.url.searchParams)).toMatchObject({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      scope: 'openid email profile',
      state: s.state,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    expect(s.url.searchParams.get('nonce')).toMatch(/^[\w-]{43}$/);
    // The verifier and nonce travel encrypted, never in the clear.
    expect(s.transaction).not.toContain(s.url.searchParams.get('nonce'));
  });

  it('signs up on first use, with a workspace, and logs in after that', async () => {
    const account = googleAccount({ name: 'Amani Okello' });
    const first = await login(account);
    expect(first.body.user).toMatchObject({
      email: account.email,
      name: 'Amani Okello',
    });
    expect(first.body.workspace).toMatchObject({
      name: "Amani Okello's workspace",
      role: 'owner',
    });
    expect(first.body.tokens.accessToken).toEqual(expect.any(String));

    const form = tokenForm();
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('redirect_uri')).toBe(REDIRECT);
    expect(form.get('client_secret')).toBe('google-client-secret');

    const me = await t.http
      .get('/api/me')
      .set({ Authorization: `Bearer ${first.body.tokens.accessToken}` })
      .expect(200);
    expect(me.body.signInMethods).toEqual({ password: false, google: true });
    expect(me.body.workspaces).toHaveLength(1);

    const again = await login(account);
    expect(again.body.user.id).toBe(first.body.user.id);
    expect(again.body.workspace).toBeNull();
  });

  it('tells Google-only accounts to use Google when they try a password', async () => {
    const account = googleAccount();
    await login(account);
    const res = await t.http
      .post('/api/auth/signin')
      .send({ email: account.email, password: 'anything at all' })
      .expect(401);
    expect(res.body.message).toContain('Continue with Google');
  });

  it('links Google to a password account with the same email once the password is confirmed', async () => {
    const existing = await signUp(
      t.http,
      'Password person',
      `taken${Date.now()}@gmail.com`,
    );
    const me = await t.http.get('/api/me').set(existing.auth).expect(200);
    const account = googleAccount({ email: me.body.user.email });

    const asked = await login(account, { expect: 409 });
    expect(asked.body).toMatchObject({
      code: 'GOOGLE_CONFIRM_PASSWORD',
      email: me.body.user.email,
      ticket: expect.any(String),
    });
    expect(asked.body.tokens).toBeUndefined();

    // Google alone isn't enough yet, and a wrong password changes nothing.
    await t.http
      .post('/api/auth/google/confirm')
      .send({ ticket: asked.body.ticket, password: 'not the password' })
      .expect(401);
    await login(account, { expect: 409 });
    await t.http
      .post('/api/auth/google/confirm')
      .send({
        ticket: tamper(asked.body.ticket),
        password: 'correct horse battery',
      })
      .expect(400);

    const confirmed = await t.http
      .post('/api/auth/google/confirm')
      .send({ ticket: asked.body.ticket, password: 'correct horse battery' })
      .expect(200);
    expect(confirmed.body.user.id).toBe(me.body.user.id);
    expect(confirmed.body.workspace).toBeNull();
    expect(confirmed.body.tokens.accessToken).toEqual(expect.any(String));

    // From now on Google alone logs in, and the password still works too.
    const again = await login(account);
    expect(again.body.user.id).toBe(me.body.user.id);
    await t.http
      .post('/api/auth/signin')
      .send({ email: me.body.user.email, password: 'correct horse battery' })
      .expect(200);
    const after = await t.http.get('/api/me').set(existing.auth).expect(200);
    expect(after.body.signInMethods).toEqual({ password: true, google: true });
    expect(after.body.workspaces).toHaveLength(1);
  });

  it('won’t confirm a link ticket that has expired', async () => {
    const existing = await signUp(
      t.http,
      'Late person',
      `late${Date.now()}@gmail.com`,
    );
    const me = await t.http.get('/api/me').set(existing.auth).expect(200);
    const asked = await login(googleAccount({ email: me.body.user.email }), {
      expect: 409,
    });
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ['Date'] });
    try {
      await t.http
        .post('/api/auth/google/confirm')
        .send({ ticket: asked.body.ticket, password: 'correct horse battery' })
        .expect(400);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses an email Google hasn’t confirmed', async () => {
    const res = await login(googleAccount({ email_verified: false }), {
      expect: 400,
    });
    expect(res.body.message).toContain('Google hasn’t confirmed the email');
  });

  it.each([
    [
      'another app’s token',
      (a: Record<string, unknown>, n: string) =>
        jwt({ ...claimsFor(a, n), aud: 'someone-else' }),
    ],
    [
      'a replayed nonce',
      (a: Record<string, unknown>) => jwt(claimsFor(a, 'old-nonce')),
    ],
    [
      'a forged signature',
      (a: Record<string, unknown>, n: string) =>
        jwt(claimsFor(a, n), stranger.privateKey),
    ],
    [
      'an expired token',
      (a: Record<string, unknown>, n: string) =>
        jwt({ ...claimsFor(a, n), exp: 1_700_000_000 }),
    ],
    [
      'another issuer',
      (a: Record<string, unknown>, n: string) =>
        jwt({ ...claimsFor(a, n), iss: 'https://evil.example' }),
    ],
  ])('refuses %s', async (_, make) => {
    const account = googleAccount();
    const res = await login(account, {
      expect: 400,
      token: (n) => make(account, n),
    });
    expect(res.body.message).toBe(
      'Google didn’t accept the sign-in. Try again.',
    );
  });

  it('refuses a callback from another browser or a tampered transaction', async () => {
    const s = await start();
    const other = await start();
    await t.http
      .post('/api/auth/google/callback')
      .send({ code: 'c', state: other.state, transaction: s.transaction })
      .expect(400);
    await t.http
      .post('/api/auth/google/callback')
      .send({
        code: 'c',
        state: s.state,
        transaction: `${s.transaction.slice(0, -4)}AAAA`,
      })
      .expect(400);
  });

  it('lets a logged-in user add Google, then log in with it', async () => {
    const user = await signUp(t.http, 'Linker');
    const account = googleAccount();
    const linked = await login(account, { auth: user });
    expect(linked.body).toEqual({ password: true, google: true });

    const res = await login(account);
    expect(res.body.user.id).toBe(user.userId);

    // Another user can't claim the same Google account.
    const other = await signUp(t.http, 'Other');
    await login(account, { auth: other, expect: 409 });

    const unlinked = await t.http
      .delete('/api/me/google')
      .set(user.auth)
      .expect(200);
    expect(unlinked.body).toEqual({ password: true, google: false });
  });

  it('won’t finish a login as a link, or a link as a login', async () => {
    const user = await signUp(t.http, 'Mixer');
    const asLogin = await start();
    await t.http
      .post('/api/me/google')
      .set(user.auth)
      .send({
        code: 'c',
        state: asLogin.state,
        transaction: asLogin.transaction,
      })
      .expect(400);
    const asLink = await start(user);
    await t.http
      .post('/api/auth/google/callback')
      .send({ code: 'c', state: asLink.state, transaction: asLink.transaction })
      .expect(400);
  });

  it('lets Google-only accounts set a password, and keeps Google until they do', async () => {
    const account = googleAccount();
    const { body } = await login(account);
    const auth = { Authorization: `Bearer ${body.tokens.accessToken}` };

    await t.http.delete('/api/me/google').set(auth).expect(400);
    const set = await t.http
      .post('/api/me/password')
      .set(auth)
      .send({ newPassword: 'a brand new phrase' })
      .expect(200);
    await t.http
      .post('/api/auth/signin')
      .send({ email: account.email, password: 'a brand new phrase' })
      .expect(200);
    const me = await t.http
      .get('/api/me')
      .set({ Authorization: `Bearer ${set.body.accessToken}` })
      .expect(200);
    expect(me.body.signInMethods).toEqual({ password: true, google: true });
  });

  it('deletes a Google-only account once they type their email', async () => {
    const account = googleAccount();
    const { body } = await login(account);
    const auth = { Authorization: `Bearer ${body.tokens.accessToken}` };
    await t.http
      .delete('/api/me')
      .set(auth)
      .send({ email: 'wrong@gmail.com' })
      .expect(400);
    await t.http
      .delete('/api/me')
      .set(auth)
      .send({ email: account.email.toUpperCase() })
      .expect(204);
  });
});
