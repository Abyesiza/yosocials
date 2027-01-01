import { AnalyticsService } from '../src/modules/analytics/analytics.service.js';
import { InstagramProvider } from '../src/modules/integrations/providers/instagram/instagram.provider.js';
import { ProviderSessionsService } from '../src/modules/integrations/sessions/provider-sessions.service.js';
import { mockFetch, type RecordedRequest } from './support/mock-fetch.js';
import {
  signUp,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './support/test-app.js';

/**
 * Instagram end to end: Facebook Login for Business (instagram_basic,
 * instagram_content_publish, instagram_manage_insights), publishing a photo,
 * a carousel and a Reel through media containers, insights, the publishing
 * limit, a removed token and disconnecting. The Graph API is stubbed (shapes
 * per developers.facebook.com/docs/instagram-platform).
 */

const GRAPH = 'graph.facebook.com/v24.0';
const IG = '17841400000000001';
const PAGE = '100000000000001';
const USER_TOKEN = 'meta-user-token-plaintext';
const PAGE_TOKEN = 'meta-page-token-plaintext';
const ALL_SCOPES = [
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_insights',
  'pages_show_list',
  'pages_read_engagement',
];

let t: TestApp;
let owner: SignedUp;
let igId: string;
let calls: RecordedRequest[];
let containers: Map<string, string>;
let nextContainer: number;
/** Container ids are unique at Instagram, so each test gets its own range. */
let run = 0;
const cid = (n: number) => `179${String(run).padStart(3, '0')}00000${n}`;
let nextMedia: number;
let granted: string[];
let linkedPage: boolean;
let mediaPublish: () => { status?: number; body?: unknown };
let insights: () => { status?: number; body?: unknown };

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

const path = (c: RecordedRequest) => `${c.url.host}${c.url.pathname}`;
const sent = (p: string, method?: string) =>
  calls.filter((c) => path(c) === p && (!method || c.method === method));
const form = (c: RecordedRequest) =>
  Object.fromEntries(new URLSearchParams(c.body as string));
const created = () => sent(`${GRAPH}/${IG}/media`, 'POST').map(form);
const published = () => sent(`${GRAPH}/${IG}/media_publish`, 'POST').map(form);

function stub() {
  const mock = mockFetch({
    [`GET ${GRAPH}/oauth/access_token`]: (req) => ({
      body: {
        access_token: req.url.searchParams.has('fb_exchange_token')
          ? USER_TOKEN
          : 'short-lived-token',
        token_type: 'bearer',
        expires_in: 5_183_944,
      },
    }),
    [`GET ${GRAPH}/me/accounts`]: () => ({
      body: {
        data: [
          {
            id: '100000000000009',
            name: 'Page without Instagram',
            access_token: 'other-page-token',
          },
          {
            id: PAGE,
            name: 'Aby Bakery',
            access_token: PAGE_TOKEN,
            ...(linkedPage && { instagram_business_account: { id: IG } }),
          },
        ],
      },
    }),
    [`GET ${GRAPH}/debug_token`]: () => ({
      body: {
        data: {
          type: 'USER',
          is_valid: true,
          scopes: granted,
          granular_scopes: [{ scope: 'instagram_basic', target_ids: [IG] }],
        },
      },
    }),
    [`POST ${GRAPH}/${IG}/media`]: (req) => {
      const id = cid(nextContainer++);
      const isVideo =
        form(req).media_type === 'REELS' || form(req).media_type === 'VIDEO';
      containers.set(id, isVideo ? 'IN_PROGRESS' : 'FINISHED');
      return { body: { id } };
    },
    [`POST ${GRAPH}/${IG}/media_publish`]: () => mediaPublish(),
    [`GET ${GRAPH}/*`]: (req) => {
      const id = req.url.pathname.split('/')[2];
      if (req.url.pathname.endsWith('/insights')) return insights();
      if (id === IG) {
        return {
          body: {
            id: IG,
            username: 'abybakery',
            name: 'Aby Bakery',
            profile_picture_url: 'https://scontent.cdninstagram.com/p.jpg',
          },
        };
      }
      if (containers.has(id)) {
        const status = containers.get(id)!;
        return {
          body: {
            id,
            status_code: status,
            ...(status === 'ERROR' && {
              status: 'Error: Unsupported video format (2207026)',
            }),
          },
        };
      }
      return {
        body: {
          id,
          permalink: `https://www.instagram.com/p/${id}/`,
          like_count: 7,
          comments_count: 2,
        },
      };
    },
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
  const [p] = res.body.customIds as string[];
  return {
    path: p,
    contentType,
    size,
    publicUrl: `https://abysocials.test/media/${p}`,
  };
}

const item = (u: { path: string; contentType: string; size: number }) => ({
  path: u.path,
  contentType: u.contentType,
  size: u.size,
  width: 1080,
  height: 1350,
});

async function publish(body: string, media: object[], expected = 200) {
  const post = await api
    .post('/posts')
    .send({ body, media, targets: [{ accountId: igId }] });
  expect(post.status).toBe(201);
  const res = await api.post(`/posts/${post.body.id}/publish`).expect(expected);
  return { post: post.body, outcome: res.body[0], res };
}

beforeAll(async () => {
  t = await startTestApp();
  owner = await signUp(t.http, 'Instagram owner');
}, 60_000);

beforeEach(() => {
  run++;
  containers = new Map();
  nextContainer = 1;
  nextMedia = 1;
  granted = ALL_SCOPES;
  linkedPage = true;
  mediaPublish = () => ({ body: { id: `1800000000000${nextMedia++}` } });
  insights = () => ({
    body: {
      data: [
        { name: 'views', values: [{ value: 900 }] },
        { name: 'reach', values: [{ value: 640 }] },
        { name: 'likes', values: [{ value: 51 }] },
        { name: 'comments', values: [{ value: 6 }] },
        { name: 'shares', values: [{ value: 4 }] },
        { name: 'saved', values: [{ value: 9 }] },
      ],
    },
  });
  stub();
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => t?.close());

describe('Instagram', () => {
  it('is listed as an OAuth platform that needs media', async () => {
    const res = await t.http.get('/api/integrations').expect(200);
    expect(
      res.body.find((p: { platform: string }) => p.platform === 'instagram'),
    ).toMatchObject({
      connect: 'oauth',
      available: true,
      maxTextLength: 2200,
      media: { required: true, video: true, maxImages: 10 },
    });
  });

  it('explains when no Page has an Instagram professional account', async () => {
    linkedPage = false;
    const start = await api.post('/accounts/oauth/instagram/start').expect(200);
    const res = await api
      .post('/accounts/oauth/instagram/callback')
      .send({ code: 'auth-code', state: start.body.state })
      .expect(400);
    expect(JSON.stringify(res.body)).toMatch(/Business or Creator account/);
  });

  it('connects with Facebook Login and keeps only the Page token, encrypted', async () => {
    const start = await api.post('/accounts/oauth/instagram/start').expect(200);
    const url = new URL(start.body.url);
    expect(url.origin + url.pathname).toBe(
      'https://www.facebook.com/v24.0/dialog/oauth',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'meta-app-id',
      redirect_uri: 'https://abysocials.test/integrations/instagram/callback',
      state: start.body.state,
      response_type: 'code',
      scope: ALL_SCOPES.join(','),
    });

    const res = await api
      .post('/accounts/oauth/instagram/callback')
      .send({ code: 'auth-code', state: start.body.state })
      .expect(201);
    expect(res.body).toMatchObject({
      platform: 'instagram',
      handle: '@abybakery',
      displayName: 'Aby Bakery',
      profileUrl: 'https://www.instagram.com/abybakery/',
      status: 'active',
    });
    igId = res.body.id;

    // The token is checked with the app token, which reports a user token.
    const [debug] = sent(`${GRAPH}/debug_token`);
    expect(debug.url.searchParams.get('input_token')).toBe('short-lived-token');
    expect(debug.headers.authorization).toBe(
      'Bearer meta-app-id|meta-app-secret',
    );

    const [short, long] = sent(`${GRAPH}/oauth/access_token`);
    expect(Object.fromEntries(short.url.searchParams)).toEqual({
      client_id: 'meta-app-id',
      client_secret: 'meta-app-secret',
      redirect_uri: 'https://abysocials.test/integrations/instagram/callback',
      code: 'auth-code',
    });
    expect(long.url.searchParams.get('grant_type')).toBe('fb_exchange_token');
    expect(long.url.searchParams.get('fb_exchange_token')).toBe(
      'short-lived-token',
    );
    // The profile is read with the Page token (instagram_basic).
    expect(sent(`${GRAPH}/${IG}`)[0].headers.authorization).toBe(
      `Bearer ${PAGE_TOKEN}`,
    );

    const [session] = await t.dataSource.query(
      `SELECT "encryptedData" FROM provider_sessions WHERE key = $1`,
      [`instagram:${IG}`],
    );
    expect(session.encryptedData).not.toContain(PAGE_TOKEN);
    const stored = await t.app
      .get(ProviderSessionsService)
      .load<Record<string, unknown>>(`instagram:${IG}`);
    expect(stored).toEqual({
      pageId: PAGE,
      pageAccessToken: PAGE_TOKEN,
      scopes: ALL_SCOPES,
    });
  });

  it('publishes a photo with its caption and links the live post', async () => {
    const photo = await upload('image/jpeg');
    const { post, outcome } = await publish('Fresh bread today #bakery', [
      item(photo),
    ]);
    expect(outcome.status).toBe('published');

    expect(created()).toEqual([
      { image_url: photo.publicUrl, caption: 'Fresh bread today #bakery' },
    ]);
    expect(published()).toEqual([{ creation_id: cid(1) }]);
    const target = (await api.get(`/posts/${post.id}`)).body.targets[0];
    expect(target).toMatchObject({
      status: 'published',
      externalUrl: 'https://www.instagram.com/p/18000000000001/',
    });
  });

  it('publishes a carousel of photos straight away', async () => {
    const a = await upload('image/jpeg');
    const b = await upload('image/jpeg');
    const { outcome } = await publish('Two photos', [item(a), item(b)]);
    expect(outcome.status).toBe('published');
    expect(created()[2]).toMatchObject({ media_type: 'CAROUSEL' });
    expect(published()).toEqual([{ creation_id: cid(3) }]);
  });

  it('waits for a Reel to process, then publishes it exactly once', async () => {
    const video = await upload('video/mp4', 5_000_000);
    const { post, outcome } = await publish('Behind the scenes', [
      { ...item(video), width: 1080, height: 1920, durationSec: 30 },
    ]);
    expect(outcome.status).toBe('processing');
    expect(created()).toEqual([
      {
        media_type: 'REELS',
        video_url: video.publicUrl,
        share_to_feed: 'true',
        caption: 'Behind the scenes',
      },
    ]);
    expect(published()).toHaveLength(0);

    await api.post(`/posts/${post.id}/sync`).expect(200);
    expect((await api.get(`/posts/${post.id}`)).body.status).toBe('publishing');

    containers.set(cid(1), 'FINISHED');
    // Two checks at once (the post page and the sweep) must not post twice.
    const [first, second] = await Promise.all([
      api.post(`/posts/${post.id}/sync`),
      api.post(`/posts/${post.id}/sync`),
    ]);
    expect([...first.body, ...second.body].map((o) => o.status)).toContain(
      'published',
    );
    expect(published()).toEqual([{ creation_id: cid(1) }]);
    const target = (await api.get(`/posts/${post.id}`)).body.targets[0];
    expect(target).toMatchObject({
      status: 'published',
      externalUrl: 'https://www.instagram.com/p/18000000000001/',
    });
  });

  it('passes on why Instagram couldn’t process a video', async () => {
    const video = await upload('video/mp4', 5_000_000);
    const { post } = await publish('Bad codec', [
      { ...item(video), durationSec: 30 },
    ]);
    containers.set(cid(1), 'ERROR');
    const synced = await api.post(`/posts/${post.id}/sync`).expect(200);
    expect(synced.body[0]).toMatchObject({ status: 'failed' });
    expect(synced.body[0].error).toMatch(/H\.264 video and AAC audio/);
    expect(published()).toHaveLength(0);
  });

  it('refuses posts without media, and WebP photos, before calling Instagram', async () => {
    const empty = await api
      .post('/posts')
      .send({ body: 'Just text', targets: [{ accountId: igId }] })
      .expect(201);
    const res = await api.post(`/posts/${empty.body.id}/publish`);
    expect(JSON.stringify(res.body)).toMatch(/Instagram posts need media/);

    const webp = await upload('image/webp');
    const { res: webpRes } = await publish('WebP', [item(webp)], 400);
    expect(JSON.stringify(webpRes.body)).toMatch(/JPEG/);
    expect(created()).toHaveLength(0);
  });

  it('stops for the day when the 100-posts limit is reached', async () => {
    mediaPublish = () => ({
      status: 400,
      body: {
        error: {
          message: 'Application request limit reached',
          type: 'OAuthException',
          code: 9,
          error_subcode: 2207042,
        },
      },
    });
    const photo = await upload('image/jpeg');
    const { post } = await publish('One too many', [item(photo)]);
    const target = (await api.get(`/posts/${post.id}`)).body.targets[0];
    // Moved to the next day rather than failed.
    expect(target.status).toBe('scheduled');
    expect(target.lastError).toMatch(/Instagram’s daily posting limit/);
    expect((await api.get(`/accounts/${igId}`)).body.status).toBe('active');
  });

  it('reads insights with instagram_manage_insights', async () => {
    await t.app.get(AnalyticsService).collectDue(owner.workspaceId);

    const lookups = calls.filter((c) => c.url.pathname.endsWith('/insights'));
    expect(lookups.length).toBeGreaterThan(0);
    expect(lookups[0].url.searchParams.get('metric')).toBe(
      'views,reach,likes,comments,shares,saved',
    );
    const list = (await api.get('/posts')).body;
    const live = (list.items ?? list).find(
      (p: { targets: { externalUrl: string | null }[] }) =>
        p.targets[0].externalUrl ===
        'https://www.instagram.com/p/18000000000001/',
    );
    expect(live.targets[0].metrics).toMatchObject({
      views: 900,
      likes: 51,
      replies: 6,
      reposts: 4,
    });
  });

  it('falls back to likes and comments when insights weren’t granted', async () => {
    const sessions = t.app.get(ProviderSessionsService);
    const key = `instagram:${IG}`;
    const stored = await sessions.load<Record<string, unknown>>(key);
    await sessions.save(key, 'instagram' as never, {
      ...stored,
      scopes: ['instagram_basic', 'instagram_content_publish'],
    });
    const photo = await upload('image/jpeg');
    const { post } = await publish('Fallback', [item(photo)]);
    const [{ externalId }] = await t.dataSource.query(
      `SELECT "externalId" FROM post_targets WHERE "postId" = $1`,
      [post.id],
    );

    const metrics = await t.app
      .get(InstagramProvider)
      .fetchMetrics({ igUserId: IG }, [externalId]);
    expect(metrics.get(externalId)).toMatchObject({ likes: 7, replies: 2 });
    expect(calls.some((c) => c.url.pathname.endsWith('/insights'))).toBe(false);
    await sessions.save(key, 'instagram' as never, stored);
  });

  it('asks for a reconnect when the person removes access', async () => {
    mockFetch({
      [`GET ${GRAPH}/${IG}`]: () => ({
        status: 400,
        body: {
          error: {
            message:
              'Error validating access token: The user has not authorized application.',
            type: 'OAuthException',
            code: 190,
            error_subcode: 458,
          },
        },
      }),
    });
    await api.post(`/accounts/${igId}/verify`).expect(400);
    const account = (await api.get(`/accounts/${igId}`)).body;
    expect(account.status).toBe('needs_reconnect');
    expect(account.lastError).toMatch(/Reconnect the account/);
  });

  it('forgets the token when the account is disconnected', async () => {
    await api.delete(`/accounts/${igId}`).expect(204);
    const rows = await t.dataSource.query(
      `SELECT 1 FROM provider_sessions WHERE key = $1`,
      [`instagram:${IG}`],
    );
    expect(rows).toHaveLength(0);
  });
});
