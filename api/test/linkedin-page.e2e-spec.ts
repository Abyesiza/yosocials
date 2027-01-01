import { AnalyticsService } from '../src/modules/analytics/analytics.service.js';
import { AudienceService } from '../src/modules/analytics/audience.service.js';
import { mockFetch, type RecordedRequest } from './support/mock-fetch.js';
import {
  signUp,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './support/test-app.js';

/**
 * LinkedIn company Pages end to end, on the separate Community Management
 * app: one sign-in connects every Page the member is a super admin of,
 * posting as the Page, post statistics, followers, disconnecting one Page,
 * and pruning statistics past LinkedIn's one-year limit. LinkedIn is stubbed
 * (shapes per learn.microsoft.com/linkedin/marketing/community-management).
 */

const API = 'api.linkedin.com';
const WWW = 'www.linkedin.com';
const MEDIA = 'abysocials.test';
const MEMBER = 'Pg12Ad34';
const ACCESS = 'li-pages-access-token-plaintext';
const ORG_A = '2414183';
const ORG_B = '5550001';
const SHARE = 'urn:li:share:7200000000000000001';

let t: TestApp;
let owner: SignedUp;
let pageA: string;
let pageB: string;
let calls: RecordedRequest[];
let acls: () => { body: unknown };

const api = {
  get: (path: string) =>
    t.http.get(`/api/workspaces/${owner.workspaceId}${path}`).set(owner.auth),
  post: (path: string) =>
    t.http.post(`/api/workspaces/${owner.workspaceId}${path}`).set(owner.auth),
  delete: (path: string) =>
    t.http
      .delete(`/api/workspaces/${owner.workspaceId}${path}`)
      .set(owner.auth),
};

const sent = (path: string) =>
  calls.filter((c) => `${c.url.host}${c.url.pathname}` === path);
const sessionKey = (org: string) => `linkedin_page:${MEMBER}:${org}`;

function stub() {
  const mock = mockFetch({
    [`POST ${WWW}/oauth/v2/accessToken`]: () => ({
      body: {
        access_token: ACCESS,
        expires_in: 5184000,
        scope: 'r_basicprofile,rw_organization_admin,w_organization_social',
      },
    }),
    [`GET ${API}/v2/me`]: () => ({
      body: { id: MEMBER, localizedFirstName: 'Aby' },
    }),
    [`GET ${API}/rest/organizationAcls`]: () => acls(),
    [`GET ${API}/rest/organizations/*`]: (req) => {
      const id = req.url.pathname.split('/').pop();
      return {
        body:
          id === ORG_A
            ? {
                id: Number(ORG_A),
                localizedName: 'Metis Analytica',
                vanityName: 'metis-analytica',
              }
            : { id: Number(ORG_B), localizedName: 'Aby Socials' },
      };
    },
    [`GET ${MEDIA}/media/*`]: () => ({ raw: 'jpeg-bytes' }),
    [`POST ${API}/rest/images`]: () => ({
      body: {
        value: {
          uploadUrl: `https://${WWW}/dms-uploads/IMG1/uploaded-image/0`,
          image: 'urn:li:image:IMG1',
        },
      },
    }),
    [`PUT ${WWW}/dms-uploads/*`]: () => ({ status: 201 }),
    [`POST ${API}/rest/posts`]: () => ({
      status: 201,
      headers: { 'x-restli-id': SHARE },
    }),
    [`GET ${API}/rest/organizationalEntityShareStatistics`]: () => ({
      body: {
        elements: [
          {
            organizationalEntity: `urn:li:organization:${ORG_A}`,
            share: SHARE,
            totalShareStatistics: {
              clickCount: 78,
              commentCount: 24,
              engagement: 0.02,
              impressionCount: 5287,
              likeCount: 14,
              shareCount: 5,
            },
          },
        ],
        paging: {},
      },
    }),
    [`GET ${API}/rest/networkSizes/*`]: () => ({
      body: { firstDegreeSize: 1234 },
    }),
    [`POST api.uploadthing.com/v6/deleteFiles`]: () => ({
      body: { success: true, deletedCount: 0 },
    }),
  });
  calls = mock.calls;
}

async function upload(contentType: string, size = 300_000) {
  const res = await api
    .post('/media/uploads')
    .send({ files: [{ contentType, size }] })
    .expect(201);
  const [path] = res.body.customIds as string[];
  return { path, contentType, size };
}

async function connect() {
  const start = await api
    .post('/accounts/oauth/linkedin_page/start')
    .expect(200);
  return {
    start,
    res: await api
      .post('/accounts/oauth/linkedin_page/callback')
      .send({ code: 'auth-code', state: start.body.state }),
  };
}

beforeAll(async () => {
  t = await startTestApp();
  owner = await signUp(t.http, 'LinkedIn Page owner');
}, 60_000);

beforeEach(() => {
  stub();
  acls = () => ({
    body: {
      elements: [
        {
          role: 'ADMINISTRATOR',
          state: 'APPROVED',
          organization: `urn:li:organization:${ORG_A}`,
          roleAssignee: `urn:li:person:${MEMBER}`,
        },
        {
          role: 'ADMINISTRATOR',
          state: 'APPROVED',
          organizationTarget: `urn:li:organization:${ORG_B}`,
          roleAssignee: `urn:li:person:${MEMBER}`,
        },
      ],
      paging: {},
    },
  });
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => t?.close());

describe('LinkedIn Pages', () => {
  it('is listed as its own OAuth platform that tracks followers', async () => {
    const res = await t.http.get('/api/integrations').expect(200);
    expect(
      res.body.find(
        (p: { platform: string }) => p.platform === 'linkedin_page',
      ),
    ).toMatchObject({
      displayName: 'LinkedIn Page',
      connect: 'oauth',
      available: true,
      supportsMetrics: true,
      tracksAudience: true,
      maxTextLength: 3000,
    });
  });

  it('explains when the member administers no Page, and connects nothing', async () => {
    acls = () => ({ body: { elements: [], paging: {} } });
    const { res } = await connect();
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/super admin of any LinkedIn Page/);
    expect((await api.get('/accounts')).body).toHaveLength(0);
  });

  it('connects every administered Page from one sign-in, on the Pages app', async () => {
    const { start, res } = await connect();
    const url = new URL(start.body.url);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'li-pages-client-id',
      redirect_uri:
        'https://abysocials.test/integrations/linkedin_page/callback',
      scope: 'r_basicprofile rw_organization_admin w_organization_social',
    });
    expect(res.status).toBe(201);

    const token = new URLSearchParams(
      sent(`${WWW}/oauth/v2/accessToken`)[0].body as string,
    );
    expect(token.get('client_id')).toBe('li-pages-client-id');
    expect(sent(`${API}/rest/organizationAcls`)[0].url.search).toBe(
      '?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=100',
    );

    const accounts = (await api.get('/accounts')).body as {
      id: string;
      platform: string;
      externalId: string;
      displayName: string;
      profileUrl: string | null;
    }[];
    expect(accounts.map((a) => [a.platform, a.displayName])).toEqual([
      ['linkedin_page', 'Metis Analytica'],
      ['linkedin_page', 'Aby Socials'],
    ]);
    expect(accounts[0].profileUrl).toBe(
      'https://www.linkedin.com/company/metis-analytica/',
    );
    [pageA, pageB] = accounts.map((a) => a.id);

    const sessions = await t.dataSource.query(
      `SELECT key, "encryptedData" FROM provider_sessions WHERE platform = 'linkedin_page' ORDER BY key`,
    );
    expect(sessions.map((s: { key: string }) => s.key)).toEqual([
      sessionKey(ORG_A),
      sessionKey(ORG_B),
    ]);
    expect(sessions[0].encryptedData).not.toContain(ACCESS);
  });

  it('reconnecting updates the Pages in place', async () => {
    await connect();
    expect((await api.get('/accounts')).body).toHaveLength(2);
  });

  it('posts as the Page, with media owned by the Page', async () => {
    const photo = await upload('image/jpeg');
    const post = await api
      .post('/posts')
      .send({
        body: 'Hiring in Kampala #jobs',
        media: [photo],
        targets: [{ accountId: pageA }],
      })
      .expect(201);
    const res = await api.post(`/posts/${post.body.id}/publish`).expect(200);
    expect(res.body[0].status).toBe('published');

    expect(sent(`${API}/rest/images`)[0].body).toEqual({
      initializeUploadRequest: { owner: `urn:li:organization:${ORG_A}` },
    });
    const [create] = sent(`${API}/rest/posts`);
    expect(create.headers.authorization).toBe(`Bearer ${ACCESS}`);
    expect(create.body).toMatchObject({
      author: `urn:li:organization:${ORG_A}`,
      content: { media: { id: 'urn:li:image:IMG1' } },
    });
  });

  it('reads post statistics for all of a Page’s posts in one call', async () => {
    const captured = await t.app
      .get(AnalyticsService)
      .collectDue(owner.workspaceId);
    expect(captured).toBe(1);

    const [lookup] = sent(`${API}/rest/organizationalEntityShareStatistics`);
    expect(lookup.url.search).toBe(
      `?q=organizationalEntity&organizationalEntity=urn%3Ali%3Aorganization%3A${ORG_A}&shares=List(${encodeURIComponent(SHARE)})`,
    );
    const list = (await api.get('/posts')).body;
    const published = (list.items ?? list).find(
      (p: { targets: { status: string }[] }) =>
        p.targets[0].status === 'published',
    );
    expect(published.targets[0].metrics).toMatchObject({
      likes: 14,
      replies: 24,
      reposts: 5,
      views: 5287,
    });
  });

  it('tracks the Page’s followers', async () => {
    expect(await t.app.get(AudienceService).collectOne(pageA)).toBe(true);
    const [size] = sent(
      `${API}/rest/networkSizes/urn%3Ali%3Aorganization%3A${ORG_A}`,
    );
    expect(size.url.searchParams.get('edgeType')).toBe(
      'COMPANY_FOLLOWED_BY_MEMBER',
    );
    const [row] = await t.dataSource.query(
      `SELECT followers FROM account_stat_snapshots WHERE "accountId" = $1`,
      [pageA],
    );
    expect(Number(row.followers)).toBe(1234);
  });

  it('deletes LinkedIn statistics older than a year, and keeps newer ones', async () => {
    await t.dataSource.query(
      `INSERT INTO account_stat_snapshots ("accountId", "capturedAt", followers, raw)
       VALUES ($1, now() - interval '400 days', 900, '{}')`,
      [pageA],
    );
    expect(await t.app.get(AnalyticsService).pruneLinkedIn()).toBe(1);
    const rows = await t.dataSource.query(
      `SELECT followers FROM account_stat_snapshots WHERE "accountId" = $1`,
      [pageA],
    );
    expect(rows.map((r: { followers: string }) => Number(r.followers))).toEqual(
      [1234],
    );
  });

  it('disconnecting one Page forgets only that Page’s token', async () => {
    await api.delete(`/accounts/${pageB}`).expect(204);
    const keys = await t.dataSource.query(
      `SELECT key FROM provider_sessions WHERE platform = 'linkedin_page'`,
    );
    expect(keys.map((k: { key: string }) => k.key)).toEqual([
      sessionKey(ORG_A),
    ]);
  });
});
