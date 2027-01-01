import { ProviderSessionsService } from '../src/modules/integrations/sessions/provider-sessions.service.js';
import { mockFetch, type RecordedRequest } from './support/mock-fetch.js';
import {
  signUp,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './support/test-app.js';

/**
 * Instagram with Unified Login: a Facebook Login for Business configuration
 * (INSTAGRAM_CONFIG_ID) that hands out a business integration system user
 * token, so people can sign in with Instagram and no Facebook Page is needed.
 * The token's granular scopes list the Instagram accounts they chose. The
 * Graph API is stubbed (shapes per developers.facebook.com/docs/facebook-login/
 * facebook-login-for-business and /docs/graph-api/reference/debug_token).
 */

const GRAPH = 'graph.facebook.com/v24.0';
const IG_A = '17841400000000101';
const IG_B = '17841400000000102';
const SUAT = 'meta-system-user-token-plaintext';
const SCOPES = [
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_insights',
];

let t: TestApp;
let owner: SignedUp;
let calls: RecordedRequest[];
let targets: string[];

const api = {
  post: (path: string) =>
    t.http.post(`/api/workspaces/${owner.workspaceId}${path}`).set(owner.auth),
  delete: (path: string) =>
    t.http
      .delete(`/api/workspaces/${owner.workspaceId}${path}`)
      .set(owner.auth),
  get: (path: string) =>
    t.http.get(`/api/workspaces/${owner.workspaceId}${path}`).set(owner.auth),
};
const path = (c: RecordedRequest) => `${c.url.host}${c.url.pathname}`;

function stub() {
  const mock = mockFetch({
    [`GET ${GRAPH}/oauth/access_token`]: () => ({
      body: { access_token: SUAT, token_type: 'bearer' },
    }),
    [`GET ${GRAPH}/debug_token`]: () => ({
      body: {
        data: {
          type: 'SYSTEM_USER',
          is_valid: true,
          expires_at: 0,
          scopes: SCOPES,
          granular_scopes: [
            { scope: 'instagram_basic', target_ids: targets },
            { scope: 'instagram_content_publish', target_ids: targets },
            { scope: 'instagram_manage_insights', target_ids: targets },
          ],
        },
      },
    }),
    [`GET ${GRAPH}/*`]: (req) => {
      const id = req.url.pathname.split('/')[2];
      const name = id === IG_A ? 'abybakery' : 'abycafe';
      return { body: { id, username: name, name } };
    },
  });
  calls = mock.calls;
}

beforeAll(async () => {
  t = await startTestApp({ INSTAGRAM_CONFIG_ID: '2277103933685578' });
  owner = await signUp(t.http, 'Instagram unified owner');
}, 60_000);

beforeEach(() => {
  targets = [IG_A, IG_B];
  stub();
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => t?.close());

async function connect(expected = 201) {
  const start = await api.post('/accounts/oauth/instagram/start').expect(200);
  return api
    .post('/accounts/oauth/instagram/callback')
    .send({ code: 'auth-code', state: start.body.state })
    .expect(expected);
}

describe('Instagram with Unified Login', () => {
  it('opens the configuration with the code grant Meta requires for system-user tokens', async () => {
    const start = await api.post('/accounts/oauth/instagram/start').expect(200);
    const url = new URL(start.body.url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'meta-app-id',
      redirect_uri: 'https://abysocials.test/integrations/instagram/callback',
      state: start.body.state,
      response_type: 'code',
      config_id: '2277103933685578',
      override_default_response_type: 'true',
    });
  });

  it('explains when no Instagram account was chosen', async () => {
    targets = [];
    const res = await connect(400);
    expect(JSON.stringify(res.body)).toMatch(/Business or Creator account/);
  });

  it('connects every chosen account with the system-user token, without a Facebook Page', async () => {
    const res = await connect();
    expect(res.body).toMatchObject({
      platform: 'instagram',
      handle: '@abybakery',
    });

    // No long-lived swap and no Page lookup: the token doesn't expire.
    const tokenCalls = calls.filter(
      (c) => path(c) === `${GRAPH}/oauth/access_token`,
    );
    expect(tokenCalls).toHaveLength(1);
    expect(calls.some((c) => path(c) === `${GRAPH}/me/accounts`)).toBe(false);
    expect(
      calls.find((c) => path(c) === `${GRAPH}/${IG_B}`)?.headers.authorization,
    ).toBe(`Bearer ${SUAT}`);

    const list = (await api.get('/accounts')).body;
    const handles = (list.items ?? list)
      .filter((a: { platform: string }) => a.platform === 'instagram')
      .map((a: { handle: string }) => a.handle)
      .sort();
    expect(handles).toEqual(['@abybakery', '@abycafe']);

    const sessions = t.app.get(ProviderSessionsService);
    for (const ig of [IG_A, IG_B]) {
      expect(await sessions.load(`instagram:${ig}`)).toEqual({
        accessToken: SUAT,
        scopes: SCOPES,
      });
    }
    const [row] = await t.dataSource.query(
      `SELECT "encryptedData" FROM provider_sessions WHERE key = $1`,
      [`instagram:${IG_A}`],
    );
    expect(row.encryptedData).not.toContain(SUAT);
  });

  it('disconnecting one account keeps the other connected', async () => {
    const list = (await api.get('/accounts')).body;
    const a = (list.items ?? list).find(
      (x: { handle: string }) => x.handle === '@abybakery',
    );
    await api.delete(`/accounts/${a.id}`).expect(204);
    const sessions = t.app.get(ProviderSessionsService);
    expect(await sessions.load(`instagram:${IG_A}`)).toBeNull();
    expect(await sessions.load(`instagram:${IG_B}`)).not.toBeNull();
  });
});
