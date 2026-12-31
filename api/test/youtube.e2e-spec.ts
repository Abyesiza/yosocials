import { AnalyticsService } from '../src/modules/analytics/analytics.service.js';
import { AudienceService } from '../src/modules/analytics/audience.service.js';
import { PublishingService } from '../src/modules/publishing/publishing.service.js';
import { mockFetch, type RecordedRequest } from './support/mock-fetch.js';
import {
  signUp,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './support/test-app.js';

/**
 * YouTube end to end: Google OAuth with PKCE and offline access, a
 * resumable upload streamed from our storage, processing, statistics, the
 * channel's subscribers, quota errors and disconnecting. Google and our
 * media URLs are stubbed (shapes per developers.google.com/youtube/v3).
 */

const GAPI = 'www.googleapis.com';
const TOKEN = 'oauth2.googleapis.com';
const MEDIA = 'abysocials.test';
const CHANNEL = 'UCabc123def456ghi789jkl0';
const ACCESS = 'ya29.youtube-access-token';
const REFRESH = '1//youtube-refresh-token';
const VIDEO_BYTES = 2048;

let t: TestApp;
let owner: SignedUp;
let ytId: string;
let calls: RecordedRequest[];
let uploadStatus: string;
let rejectionReason: string | undefined;
let tokenExpiresIn: number;
let finishUpload: () => { status?: number; body?: unknown };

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
const form = (c: RecordedRequest) => new URLSearchParams(c.body as string);

function stub() {
  const mock = mockFetch({
    [`POST ${TOKEN}/token`]: () => ({
      body: {
        access_token: ACCESS,
        expires_in: tokenExpiresIn,
        refresh_token: REFRESH,
        scope:
          'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
        token_type: 'Bearer',
      },
    }),
    [`POST ${TOKEN}/revoke`]: () => ({ body: {} }),
    [`GET ${GAPI}/youtube/v3/channels`]: (req) => ({
      body: {
        items: [
          {
            id: CHANNEL,
            snippet: {
              title: 'Kampala Coffee',
              customUrl: '@kampalacoffee',
              thumbnails: {
                default: { url: 'https://yt3.ggpht.com/a/default.jpg' },
                medium: { url: 'https://yt3.ggpht.com/a/medium.jpg' },
              },
            },
            ...(req.url.searchParams.get('part')?.includes('statistics') && {
              statistics: {
                viewCount: '90000',
                subscriberCount: '1520',
                hiddenSubscriberCount: false,
                videoCount: '64',
              },
            }),
            ...(req.url.searchParams.get('part')?.includes('status') && {
              status: { longUploadsStatus: 'eligible' },
            }),
          },
        ],
      },
    }),
    [`GET ${MEDIA}/media/*`]: () => ({ raw: 'v'.repeat(VIDEO_BYTES) }),
    [`POST ${GAPI}/upload/youtube/v3/videos`]: () => ({
      headers: {
        location: `https://${GAPI}/upload/youtube/v3/videos?uploadType=resumable&upload_id=UPLOAD1`,
      },
    }),
    [`PUT ${GAPI}/upload/youtube/v3/videos`]: () => finishUpload(),
    [`GET ${GAPI}/youtube/v3/videos`]: (req) =>
      req.url.searchParams.get('part') === 'statistics'
        ? {
            body: {
              items: [
                {
                  id: 'vid_ABC123',
                  statistics: {
                    viewCount: '1200',
                    likeCount: '85',
                    commentCount: '9',
                    favoriteCount: '0',
                  },
                },
              ],
            },
          }
        : {
            body: {
              items: [
                {
                  id: 'vid_ABC123',
                  status: {
                    uploadStatus,
                    rejectionReason,
                    privacyStatus: 'public',
                  },
                  processingDetails: { processingStatus: 'succeeded' },
                },
              ],
            },
          },
    [`POST api.uploadthing.com/v6/deleteFiles`]: () => ({
      body: { success: true, deletedCount: 0 },
    }),
  });
  calls = mock.calls;
}

async function upload(contentType: string) {
  const res = await api
    .post('/media/uploads')
    .send({ files: [{ contentType, size: VIDEO_BYTES }] })
    .expect(201);
  const [path] = res.body.customIds as string[];
  return { path, contentType, size: VIDEO_BYTES };
}

const OPTIONS = { privacy: 'public', madeForKids: false };

async function createPost(
  body: string,
  media: object[],
  options: object | null = OPTIONS,
  expected = 201,
) {
  return api
    .post('/posts')
    .send({
      body,
      media,
      targets: [{ accountId: ytId, ...(options && { options }) }],
    })
    .expect(expected);
}

beforeAll(async () => {
  t = await startTestApp();
  owner = await signUp(t.http, 'YouTube owner');
}, 60_000);

beforeEach(() => {
  uploadStatus = 'uploaded';
  rejectionReason = undefined;
  tokenExpiresIn = 3599;
  finishUpload = () => ({
    body: {
      id: 'vid_ABC123',
      status: { uploadStatus: 'uploaded', privacyStatus: 'public' },
    },
  });
  stub();
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => t?.close());

describe('YouTube', () => {
  it('is listed as an OAuth video platform with YouTube’s limits', async () => {
    const res = await t.http.get('/api/integrations').expect(200);
    expect(
      res.body.find((p: { platform: string }) => p.platform === 'youtube'),
    ).toMatchObject({
      connect: 'oauth',
      available: true,
      maxTextLength: 5000,
      media: { required: true, video: true, maxImages: 0 },
    });
  });

  it('connects with Google OAuth (PKCE, offline access) and keeps tokens encrypted', async () => {
    const start = await api.post('/accounts/oauth/youtube/start').expect(200);
    const url = new URL(start.body.url);
    expect(url.origin + url.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      response_type: 'code',
      client_id: 'google-client-id',
      redirect_uri: 'https://abysocials.test/integrations/youtube/callback',
      scope:
        'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
      state: start.body.state,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
    });
    expect(params.code_challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const res = await api
      .post('/accounts/oauth/youtube/callback')
      .send({ code: 'auth-code', state: start.body.state })
      .expect(201);
    expect(res.body).toMatchObject({
      platform: 'youtube',
      handle: '@kampalacoffee',
      displayName: 'Kampala Coffee',
      profileUrl: 'https://www.youtube.com/@kampalacoffee',
      status: 'active',
    });
    ytId = res.body.id;

    const token = form(sent(`${TOKEN}/token`)[0]);
    expect(token.get('grant_type')).toBe('authorization_code');
    expect(token.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(token.get('client_secret')).toBe('google-client-secret');
    const [session] = await t.dataSource.query(
      `SELECT "encryptedData" FROM provider_sessions WHERE key = $1`,
      [`youtube:${CHANNEL}`],
    );
    expect(session.encryptedData).not.toContain(ACCESS);
    expect(session.encryptedData).not.toContain(REFRESH);
  });

  it('asks for the audience choice before a video can go out', async () => {
    const video = await upload('video/mp4');
    const post = await createPost('Our new roast', [video], null);
    const res = await api.post(`/posts/${post.body.id}/publish`).expect(400);
    expect(JSON.stringify(res.body)).toMatch(/made for kids/);
    expect(sent(`${GAPI}/upload/youtube/v3/videos`)).toHaveLength(0);
  });

  it('refuses posts without a video before calling YouTube', async () => {
    const res = await api
      .post('/posts')
      .send({
        body: 'Text only',
        targets: [{ accountId: ytId, options: OPTIONS }],
      })
      .expect(201);
    const out = await api.post(`/posts/${res.body.id}/publish`).expect(400);
    expect(JSON.stringify(out.body)).toMatch(/add a video/);
    expect(calls.filter((c) => c.url.host === GAPI)).toHaveLength(0);
  });

  it('uploads with the resumable protocol, streaming the file, then follows processing', async () => {
    const video = await upload('video/mp4');
    const post = await createPost(
      'Bugisu roast launch <limited>\nFresh from Mount Elgon. #coffee #uganda',
      [video],
      {
        privacy: 'unlisted',
        madeForKids: false,
        categoryId: '26',
        tags: ['coffee', 'Kampala cafe'],
        notifySubscribers: false,
        alteredContent: false,
        paidPromotion: true,
      },
    );
    const outcome = await api
      .post(`/posts/${post.body.id}/publish`)
      .expect(200);
    expect(outcome.body[0].status).toBe('processing');

    const [init] = sent(`${GAPI}/upload/youtube/v3/videos`).filter(
      (c) => c.method === 'POST',
    );
    expect(Object.fromEntries(init.url.searchParams)).toEqual({
      uploadType: 'resumable',
      part: 'snippet,status,paidProductPlacementDetails',
      notifySubscribers: 'false',
    });
    expect(init.headers).toMatchObject({
      authorization: `Bearer ${ACCESS}`,
      'x-upload-content-length': String(VIDEO_BYTES),
      'x-upload-content-type': 'video/mp4',
    });
    expect(init.body).toEqual({
      snippet: {
        // YouTube refuses < and >, so they're swapped for look-alikes.
        title: 'Bugisu roast launch ‹limited›',
        description:
          'Bugisu roast launch ‹limited›\nFresh from Mount Elgon. #coffee #uganda',
        tags: ['coffee', 'Kampala cafe'],
        categoryId: '26',
      },
      status: {
        privacyStatus: 'unlisted',
        selfDeclaredMadeForKids: false,
        containsSyntheticMedia: false,
      },
      paidProductPlacementDetails: { hasPaidProductPlacement: true },
    });

    const [put] = sent(`${GAPI}/upload/youtube/v3/videos`).filter(
      (c) => c.method === 'PUT',
    );
    expect(put.url.searchParams.get('upload_id')).toBe('UPLOAD1');
    expect(put.headers['content-type']).toBe('video/mp4');
    expect((put.body as Uint8Array).length).toBe(VIDEO_BYTES);

    const targetId = post.body.targets[0].id;
    const publishing = t.app.get(PublishingService);
    expect(await publishing.checkProcessing(targetId)).toBe('processing');
    uploadStatus = 'processed';
    expect(await publishing.checkProcessing(targetId)).toBeNull();
    const target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target).toMatchObject({
      status: 'published',
      externalUrl: 'https://www.youtube.com/watch?v=vid_ABC123',
    });
  });

  it('links vertical videos up to 3 minutes as Shorts', async () => {
    const video = await upload('video/mp4');
    const post = await createPost('Pour-over in 30 seconds', [
      { ...video, width: 1080, height: 1920, durationSec: 30 },
    ]);
    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    const target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target.externalUrl).toBe(
      'https://www.youtube.com/shorts/vid_ABC123',
    );
  });

  it('explains a rejected video in plain words', async () => {
    const video = await upload('video/mp4');
    const post = await createPost('Copyrighted track', [video]);
    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    uploadStatus = 'rejected';
    rejectionReason = 'copyright';
    await t.app.get(PublishingService).checkProcessing(post.body.targets[0].id);
    const target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target.status).toBe('failed');
    expect(target.lastError).toMatch(/copyright/);
  });

  it('turns YouTube’s project-wide quota error into a wait, not a broken account', async () => {
    finishUpload = () => ({
      status: 403,
      body: {
        error: {
          code: 403,
          message:
            'The request cannot be completed because you have exceeded your quota.',
          errors: [{ reason: 'quotaExceeded', domain: 'youtube.quota' }],
        },
      },
    });
    const video = await upload('video/mp4');
    const post = await createPost('Over quota', [video]);
    const res = await api.post(`/posts/${post.body.id}/publish`).expect(200);
    expect(res.body[0].error).toMatch(/daily limit/);
    expect((await api.get(`/accounts/${ytId}`)).body.status).toBe('active');
  });

  it('shows whether the channel can upload videos over 15 minutes', async () => {
    const res = await api.get(`/accounts/${ytId}/creator-info`).expect(200);
    expect(res.body).toEqual({
      channelTitle: 'Kampala Coffee',
      longUploads: 'eligible',
      maxDurationSec: 15 * 60,
    });
  });

  it('reads views, likes and comments in one call per 50 videos', async () => {
    const captured = await t.app
      .get(AnalyticsService)
      .collectDue(owner.workspaceId);
    expect(captured).toBeGreaterThan(0);
    const [lookup] = sent(`${GAPI}/youtube/v3/videos`);
    expect(lookup.url.searchParams.get('part')).toBe('statistics');
    expect(lookup.url.searchParams.get('id')).toContain('vid_ABC123');
  });

  it('tracks subscribers for the audience report', async () => {
    expect(await t.app.get(AudienceService).collectDue(owner.workspaceId)).toBe(
      1,
    );
    const [snap] = await t.dataSource.query(
      `SELECT followers, posts FROM account_stat_snapshots WHERE "accountId" = $1`,
      [ytId],
    );
    // bigint columns come back as strings.
    expect(snap).toMatchObject({ followers: '1520', posts: '64' });
  });

  it('refreshes an expired access token with the refresh token', async () => {
    tokenExpiresIn = 3599;
    await t.dataSource.query(
      `UPDATE provider_sessions SET "updatedAt" = now() WHERE key = $1`,
      [`youtube:${CHANNEL}`],
    );
    // Make the stored token look expired by connecting again with a short-lived one.
    tokenExpiresIn = 1;
    const start = await api.post('/accounts/oauth/youtube/start').expect(200);
    await api
      .post('/accounts/oauth/youtube/callback')
      .send({ code: 'again', state: start.body.state })
      .expect(201);
    calls.length = 0;
    tokenExpiresIn = 3599;
    await api.get(`/accounts/${ytId}/creator-info`).expect(200);
    const refresh = sent(`${TOKEN}/token`).map(form);
    expect(refresh[0].get('grant_type')).toBe('refresh_token');
    expect(refresh[0].get('refresh_token')).toBe(REFRESH);
  });

  it('revokes Google’s grant on disconnect', async () => {
    await api.delete(`/accounts/${ytId}`).expect(204);
    const [revoke] = sent(`${TOKEN}/revoke`);
    expect(form(revoke).get('token')).toBe(REFRESH);
    const sessions = await t.dataSource.query(
      `SELECT 1 FROM provider_sessions WHERE key = $1`,
      [`youtube:${CHANNEL}`],
    );
    expect(sessions).toHaveLength(0);
  });
});
