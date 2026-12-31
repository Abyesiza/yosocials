import { createHmac } from 'node:crypto';
import { AnalyticsService } from '../src/modules/analytics/analytics.service.js';
import { AudienceService } from '../src/modules/analytics/audience.service.js';
import { TikTokApi } from '../src/modules/integrations/providers/tiktok/tiktok-api.js';
import { ProviderSessionsService } from '../src/modules/integrations/sessions/provider-sessions.service.js';
import { PublishingService } from '../src/modules/publishing/publishing.service.js';
import { mockFetch, type RecordedRequest } from './support/mock-fetch.js';
import {
  signUp,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './support/test-app.js';

/**
 * TikTok end to end: OAuth connect, media uploads (UploadThing), Direct
 * Post and inbox uploads, asynchronous publish status, metrics and
 * disconnecting. TikTok and UploadThing are stubbed.
 */

const TT = 'open.tiktokapis.com';
const UT = 'api.uploadthing.com';
const OPEN_ID = 'open-id-123';
const ACCESS = 'act.access-token-plaintext';

let t: TestApp;
let owner: SignedUp;
let tiktokId: string;
let calls: RecordedRequest[];
/** Raw JSON, so tests can send 19-digit ids the way TikTok does. */
let publishStatus = '{"status":"PROCESSING_DOWNLOAD"}';
let privacyOptions = ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'];
/** An error code for TikTok's Direct Post init to answer with, if any. */
let videoInitError: string | null = null;
let collabEligibility = { collab_access: true, collab_limit_reached: false };
/** An error code for the music library to answer with, if any. */
let cmlError: string | null = null;

const ok = (data: unknown) => ({ body: { data, error: { code: 'ok' } } });

const api = {
  get: (path: string) =>
    t.http.get(`/api/workspaces/${owner.workspaceId}${path}`).set(owner.auth),
  post: (path: string) =>
    t.http.post(`/api/workspaces/${owner.workspaceId}${path}`).set(owner.auth),
  patch: (path: string) =>
    t.http.patch(`/api/workspaces/${owner.workspaceId}${path}`).set(owner.auth),
  delete: (path: string) =>
    t.http
      .delete(`/api/workspaces/${owner.workspaceId}${path}`)
      .set(owner.auth),
};

const sent = (path: string) =>
  calls.filter((c) => `${c.url.host}${c.url.pathname}` === path);

function stub() {
  const mock = mockFetch({
    [`POST ${TT}/v2/oauth/token/`]: (req) =>
      new URLSearchParams(req.body as string).get('grant_type') ===
      'client_credentials'
        ? {
            body: {
              access_token: 'clt.app-token',
              expires_in: 7200,
              token_type: 'Bearer',
            },
          }
        : {
            body: {
              access_token: ACCESS,
              expires_in: 86400,
              open_id: OPEN_ID,
              refresh_token: 'rft.refresh-token',
              refresh_expires_in: 31536000,
              scope:
                'user.info.basic,user.info.profile,user.info.stats,video.publish,video.upload,video.list,video.collab',
              token_type: 'Bearer',
            },
          },
    [`GET ${TT}/v2/discovery/cml/trending_list/`]: () =>
      cmlError
        ? {
            status: 401,
            body: { data: {}, error: { code: cmlError, message: 'no' } },
          }
        : {
            raw: JSON.stringify({
              data: { list: TRACKS },
              error: { code: 'ok' },
            }),
          },
    [`GET ${TT}/v2/post/publish/collab/initiation_eligibility/`]: () =>
      ok(collabEligibility),
    [`GET ${TT}/v2/post/publish/check_username/`]: (req) =>
      ok({
        valid_username:
          req.url.searchParams.get('creator_username') !== 'nobody_here',
      }),
    [`POST ${TT}/v2/collab/invitation/status/get/`]: () =>
      ok({
        has_collab: true,
        invitees: [
          {
            invitee_username: 'creator_a',
            collab_invitation_status: 'accepted',
          },
          {
            invitee_username: 'creator_b',
            collab_invitation_status: 'pending',
          },
        ],
      }),
    [`GET ${TT}/v2/post/publish/collab/invitation/`]: () => ({
      raw: '{"data":{"invitations":[{"item_id":7710653620466781441,"initiator_username":"friend","collab_video_link":"https://www.tiktok.com/@friend/video/7710653620466781441"}]},"error":{"code":"ok"}}',
    }),
    [`POST ${TT}/v2/post/publish/collab/invitation/respond/`]: () =>
      ok({ invitation_status: 'accepted' }),
    [`GET ${TT}/v2/post/publish/collab/post_list/`]: () => ok({ posts: [] }),
    [`POST ${TT}/v2/post/publish/collab/post_list/leave/`]: () =>
      ok({ left_collab: true }),
    [`POST ${TT}/v2/oauth/revoke/`]: () => ({ body: {} }),
    [`GET ${TT}/v2/user/info/`]: () =>
      ok({
        user: {
          open_id: OPEN_ID,
          display_name: 'Creator',
          username: 'creator',
          avatar_url: 'https://p16.tiktokcdn.com/avatar.jpg',
          profile_deep_link: 'https://vm.tiktok.com/creator',
          follower_count: 51234,
          following_count: 80,
          likes_count: 1200000,
          video_count: 240,
        },
      }),
    [`POST ${TT}/v2/post/publish/creator_info/query/`]: () =>
      ok({
        creator_avatar_url: 'https://p16.tiktokcdn.com/avatar.jpg',
        creator_username: 'creator',
        creator_nickname: 'Creator',
        privacy_level_options: privacyOptions,
        comment_disabled: false,
        duet_disabled: true,
        stitch_disabled: false,
        max_video_post_duration_sec: 300,
      }),
    [`POST ${TT}/v2/post/publish/video/init/`]: () =>
      videoInitError
        ? {
            status: 403,
            body: { data: {}, error: { code: videoInitError, message: 'no' } },
          }
        : ok({ publish_id: 'v_pub_url~v2.1' }),
    [`POST ${TT}/v2/post/publish/content/init/`]: () =>
      ok({ publish_id: 'p_pub_url~v2.2' }),
    [`POST ${TT}/v2/post/publish/status/fetch/`]: () => ({
      raw: `{"data":${publishStatus},"error":{"code":"ok"}}`,
    }),
    [`POST ${TT}/v2/video/query/`]: (req) =>
      ok({
        videos: (
          req.body as { filters: { video_ids: string[] } }
        ).filters.video_ids.map((id) => ({
          id,
          share_url: `https://www.tiktok.com/@creator/video/${id}`,
          like_count: 40,
          comment_count: 5,
          share_count: 3,
          view_count: 1200,
        })),
      }),
    [`POST ${UT}/v6/deleteFiles`]: (req) => ({
      body: {
        success: true,
        deletedCount:
          (req.body as { customIds?: string[] }).customIds?.length ?? 0,
      },
    }),
  });
  calls = mock.calls;
}

/** What the web app's UploadThing route does: reserve a custom id, then upload under it. */
async function upload(contentType: string) {
  const res = await api
    .post('/media/uploads')
    .send({ files: [{ contentType, size: 5_000_000 }] })
    .expect(201);
  const [path] = res.body.customIds as string[];
  return { path, publicUrl: `https://abysocials.test/media/${path}` };
}

const TRACKS = [
  {
    rank_position: '2',
    commercial_music_id: '7584036660708460561',
    commercial_music_name: 'Second',
    artist: 'B',
    duration: 120,
    genres: ['POP'],
    trending_history: [],
    full_duration_song_clip: {
      song_clip_id: '-1',
      preview_url: '',
      duration: 0,
    },
    trending_song_clip: {
      song_clip_id: '7584037896080918530',
      preview_url: 'https://sf16.tiktokcdn.com/2',
      duration: 15,
    },
  },
  {
    rank_position: '1',
    commercial_music_id: '7584036660708460560',
    commercial_music_name: 'Sunset in Girona',
    artist: 'Noah Preminger & Max Light',
    duration: 281,
    genres: ['JAZZ'],
    thumbnail_url: 'https://p16.tiktokcdn.com/thumb.jpeg',
    trending_history: [
      { date: '2026-12-29', rank_position_daily: '1' },
      { date: '2026-12-27', rank_position_daily: '9' },
      { date: '2026-12-28', rank_position_daily: 'NULL' },
    ],
    full_duration_song_clip: {
      song_clip_id: '7584037896080902145',
      preview_url: 'https://sf16.tiktokcdn.com/full',
      duration: 281,
    },
    trending_song_clip: {
      song_clip_id: '7584037896080918529',
      preview_url: 'https://sf16.tiktokcdn.com/trend',
      duration: 19,
    },
  },
];

/** Signs a webhook body the way TikTok does. */
function signed(body: unknown, secret = 'test-client-secret', at = Date.now()) {
  const raw = JSON.stringify(body);
  const t = Math.floor(at / 1000);
  const s = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  return { raw, signature: `t=${t},s=${s}` };
}

beforeAll(async () => {
  t = await startTestApp();
  owner = await signUp(t.http, 'TikTok owner');
}, 60_000);

/** Flips TIKTOK_DIRECT_POST_AUDITED for one test; it's on by default, as in production. */
const audited = (on: boolean) => {
  t.app.get(TikTokApi).directPostAudited = on;
};

beforeEach(() => stub());
afterEach(() => {
  vi.unstubAllGlobals();
  audited(true);
});
afterAll(() => t?.close());

describe('TikTok', () => {
  it('is listed as an OAuth platform that needs media', async () => {
    const res = await t.http.get('/api/integrations').expect(200);
    expect(
      res.body.find((p: { platform: string }) => p.platform === 'tiktok'),
    ).toMatchObject({
      connect: 'oauth',
      available: true,
      maxTextLength: 2200,
      media: { required: true, video: true, maxImages: 35 },
    });
  });

  it('refuses pasted credentials', async () => {
    await api
      .post('/accounts')
      .send({ platform: 'tiktok', credentials: {} })
      .expect(400);
  });

  it('builds the authorize URL with a signed state', async () => {
    const res = await api.post('/accounts/oauth/tiktok/start').expect(200);
    const url = new URL(res.body.url);
    expect(url.origin + url.pathname).toBe(
      'https://www.tiktok.com/v2/auth/authorize/',
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_key: 'test-client-key',
      response_type: 'code',
      redirect_uri: 'https://abysocials.test/integrations/tiktok/callback',
      scope:
        'user.info.basic,user.info.profile,user.info.stats,video.publish,video.upload,video.list,video.collab',
      state: res.body.state,
      disable_auto_auth: '1',
    });
  });

  it('rejects a tampered state, or one started by someone else', async () => {
    const { state } = (await api.post('/accounts/oauth/tiktok/start')).body;
    await api
      .post('/accounts/oauth/tiktok/callback')
      .send({ code: 'c', state: `${state}x` })
      .expect(400);

    const other = await signUp(t.http, 'Someone else');
    const foreign = (
      await t.http
        .post(
          `/api/workspaces/${other.workspaceId}/accounts/oauth/tiktok/start`,
        )
        .set(other.auth)
    ).body.state;
    await api
      .post('/accounts/oauth/tiktok/callback')
      .send({ code: 'c', state: foreign })
      .expect(400);
    expect(sent(`${TT}/v2/oauth/token/`)).toHaveLength(0);
  });

  it('connects through OAuth and keeps the tokens encrypted', async () => {
    const { state } = (await api.post('/accounts/oauth/tiktok/start')).body;
    const res = await api
      .post('/accounts/oauth/tiktok/callback')
      .send({ code: 'auth-code', state })
      .expect(201);

    expect(res.body).toMatchObject({
      platform: 'tiktok',
      handle: '@creator',
      displayName: 'Creator',
      status: 'active',
    });
    expect(JSON.stringify(res.body)).not.toContain(ACCESS);
    tiktokId = res.body.id;

    const token = sent(`${TT}/v2/oauth/token/`)[0];
    expect(new URLSearchParams(token.body as string).get('code')).toBe(
      'auth-code',
    );
    const [session] = await t.dataSource.query(
      `SELECT "encryptedData" FROM provider_sessions WHERE key = $1`,
      [`tiktok:${OPEN_ID}`],
    );
    expect(session.encryptedData).not.toContain(ACCESS);
  });

  it('returns creator info for the composer', async () => {
    const res = await api.get(`/accounts/${tiktokId}/creator-info`).expect(200);
    expect(res.body).toEqual({
      nickname: 'Creator',
      username: 'creator',
      avatarUrl: 'https://p16.tiktokcdn.com/avatar.jpg',
      privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
      commentDisabled: false,
      duetDisabled: true,
      stitchDisabled: false,
      maxVideoPostDurationSec: 300,
      canDirectPost: true,
      canUploadToInbox: true,
      directPostAudited: true,
      collab: { granted: true, eligible: true, limitReached: false },
    });

    // An unaudited app (a sandbox) only offers what TikTok accepts from it.
    audited(false);
    const sandbox = await api
      .get(`/accounts/${tiktokId}/creator-info`)
      .expect(200);
    expect(sandbox.body).toMatchObject({
      privacyLevelOptions: ['SELF_ONLY'],
      directPostAudited: false,
    });
  });

  it('keeps direct posts private when the app isn’t audited', async () => {
    audited(false);
    const video = await upload('video/mp4');
    const media = [
      { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
    ];
    const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();

    const pub = await api
      .post('/posts')
      .send({
        body: 'Public',
        media,
        scheduledAt,
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'PUBLIC_TO_EVERYONE' },
          },
        ],
      })
      .expect(400);
    expect(pub.body.message.join(' ')).toMatch(/choose “Only me”/);

    const branded = await api
      .post('/posts')
      .send({
        body: 'Sponsored',
        media,
        scheduledAt,
        targets: [
          {
            accountId: tiktokId,
            options: {
              mode: 'direct',
              privacyLevel: 'FOLLOWER_OF_CREATOR',
              brandedContent: true,
            },
          },
        ],
      })
      .expect(400);
    expect(branded.body.message.join(' ')).toMatch(/TikTok inbox/);

    // The inbox isn't restricted.
    await api
      .post('/posts')
      .send({
        body: 'Public via inbox',
        media,
        scheduledAt,
        targets: [{ accountId: tiktokId, options: { mode: 'inbox' } }],
      })
      .expect(201)
      .then((res) => api.post(`/posts/${res.body.id}/unschedule`).expect(200));
    expect(sent(`${TT}/v2/post/publish/video/init/`)).toHaveLength(0);
  });

  it('moves a post to the next day when TikTok’s daily creator cap for the app is hit', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Sixth creator',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'SELF_ONLY' },
          },
        ],
      })
      .expect(201);
    videoInitError = 'reached_active_user_cap';
    const res = await api.post(`/posts/${post.body.id}/publish`).expect(200);
    videoInitError = null;
    expect(res.body[0].status).toBe('scheduled');
    const account = await api.get(`/accounts/${tiktokId}`).expect(200);
    expect(account.body.status).toBe('active');
    await api.post(`/posts/${post.body.id}/unschedule`).expect(200);
  });

  it('names uploads under the workspace and enforces the media rules', async () => {
    const res = await api
      .post('/media/uploads')
      .send({
        files: [
          { contentType: 'image/jpeg', size: 300_000 },
          { contentType: 'image/webp', size: 300_000 },
        ],
      })
      .expect(201);
    expect(res.body.customIds).toEqual([
      expect.stringMatching(
        new RegExp(`^${owner.workspaceId}_[0-9a-f-]{36}\\.jpg$`),
      ),
      expect.stringMatching(
        new RegExp(`^${owner.workspaceId}_[0-9a-f-]{36}\\.webp$`),
      ),
    ]);

    const reject = (files: unknown[]) =>
      api.post('/media/uploads').send({ files }).expect(400);
    await reject([{ contentType: 'application/pdf', size: 10 }]);
    await reject([{ contentType: 'image/jpeg', size: 17 * 1024 * 1024 }]);
    await reject([
      { contentType: 'video/mp4', size: 10 },
      { contentType: 'image/jpeg', size: 10 },
    ]);
  });

  it('keeps media to one video or images only, from this workspace', async () => {
    const video = await upload('video/mp4');
    const image = await upload('image/jpeg');
    const item = (u: { path: string }, contentType: string) => ({
      path: u.path,
      contentType,
      size: 5_000_000,
    });
    const base = { body: 'Caption', targets: [{ accountId: tiktokId }] };

    await api
      .post('/posts')
      .send({
        ...base,
        media: [item(video, 'video/mp4'), item(image, 'image/jpeg')],
      })
      .expect(400);
    await api
      .post('/posts')
      .send({
        ...base,
        media: [
          item(
            {
              path: video.path.replace(owner.workspaceId, crypto.randomUUID()),
            },
            'video/mp4',
          ),
        ],
      })
      .expect(400);
  });

  it('only schedules TikTok posts that have media and settings', async () => {
    const res = await api
      .post('/posts')
      .send({
        body: 'Caption',
        scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
        targets: [{ accountId: tiktokId }],
      })
      .expect(400);
    expect(res.body.message.join(' ')).toMatch(/add a video or photos/);

    await api
      .post('/posts')
      .send({
        body: 'Caption',
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'EVERYONE' },
          },
        ],
      })
      .expect(400);
  });

  it('direct-posts a video, then follows TikTok’s processing to the live post', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Watch this #fyp',
        media: [
          {
            path: video.path,
            contentType: 'video/mp4',
            size: 5_000_000,
            durationSec: 42,
          },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: {
              mode: 'direct',
              privacyLevel: 'SELF_ONLY',
              allowComment: true,
              allowDuet: true,
              isAigc: true,
            },
          },
        ],
      })
      .expect(201);
    expect(post.body.media[0].url).toBe(video.publicUrl);

    const outcomes = await api
      .post(`/posts/${post.body.id}/publish`)
      .expect(200);
    expect(outcomes.body).toEqual([
      { targetId: post.body.targets[0].id, status: 'processing' },
    ]);
    expect(sent(`${TT}/v2/post/publish/creator_info/query/`)).toHaveLength(1);
    expect(sent(`${TT}/v2/post/publish/video/init/`)[0].body).toEqual({
      post_info: {
        title: 'Watch this #fyp',
        privacy_level: 'SELF_ONLY',
        disable_comment: false,
        // The creator turned duets off in TikTok, which wins over the choice.
        disable_duet: true,
        disable_stitch: true,
        brand_content_toggle: false,
        brand_organic_toggle: false,
        is_aigc: true,
      },
      source_info: { source: 'PULL_FROM_URL', video_url: video.publicUrl },
    });

    publishStatus = '{"status":"PROCESSING_DOWNLOAD"}';
    await api.post(`/posts/${post.body.id}/sync`).expect(200);
    expect((await api.get(`/posts/${post.body.id}`)).body.status).toBe(
      'publishing',
    );

    publishStatus =
      '{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7300000000000000001]}';
    const synced = await api.post(`/posts/${post.body.id}/sync`).expect(200);
    expect(synced.body[0].status).toBe('published');
    const target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target).toMatchObject({
      status: 'published',
      externalUrl: 'https://www.tiktok.com/@creator/video/7300000000000000001',
    });

    await t.app.get(AnalyticsService).collectDue(owner.workspaceId);
    const after = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(after.metrics).toMatchObject({
      likes: 40,
      replies: 5,
      reposts: 3,
      views: 1200,
    });
  });

  it('waits for TikTok’s moderation before linking a public post', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Public launch',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'PUBLIC_TO_EVERYONE' },
          },
        ],
      })
      .expect(201);
    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    expect(sent(`${TT}/v2/post/publish/video/init/`)[0].body).toMatchObject({
      post_info: { privacy_level: 'PUBLIC_TO_EVERYONE' },
    });

    // Complete, but still under review: no public id yet.
    publishStatus = '{"status":"PUBLISH_COMPLETE"}';
    const pending = await api.post(`/posts/${post.body.id}/sync`).expect(200);
    expect(pending.body[0].status).toBe('processing');
    let target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target.lastError).toMatch(/reviewing/);

    publishStatus =
      '{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7300000000000000002]}';
    await api.post(`/posts/${post.body.id}/sync`).expect(200);
    target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target).toMatchObject({
      status: 'published',
      lastError: null,
      externalUrl: 'https://www.tiktok.com/@creator/video/7300000000000000002',
    });
  });

  it('lets the check-publish job settle one post, then stop', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Followed',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'SELF_ONLY' },
          },
        ],
      })
      .expect(201);
    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    const targetId = post.body.targets[0].id;
    const publishing = t.app.get(PublishingService);

    publishStatus = '{"status":"PROCESSING_DOWNLOAD"}';
    expect(await publishing.checkProcessing(targetId)).toBe('processing');
    publishStatus = '{"status":"PUBLISH_COMPLETE"}';
    expect(await publishing.checkProcessing(targetId)).toBeNull();
    // Settled: later checks don't ask TikTok again.
    const before = sent(`${TT}/v2/post/publish/status/fetch/`).length;
    expect(await publishing.checkProcessing(targetId)).toBeNull();
    expect(sent(`${TT}/v2/post/publish/status/fetch/`)).toHaveLength(before);
  });

  it('marks a private post published without waiting for a public id', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Just for me',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'SELF_ONLY' },
          },
        ],
      })
      .expect(201);
    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    publishStatus = '{"status":"PUBLISH_COMPLETE"}';
    const synced = await api.post(`/posts/${post.body.id}/sync`).expect(200);
    expect(synced.body[0].status).toBe('published');
  });

  it('sends photos to the TikTok inbox as a draft', async () => {
    const photos = [await upload('image/jpeg'), await upload('image/webp')];
    const post = await api
      .post('/posts')
      .send({
        body: 'Our new menu',
        media: [
          { path: photos[0].path, contentType: 'image/jpeg', size: 300_000 },
          { path: photos[1].path, contentType: 'image/webp', size: 300_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'inbox', photoTitle: 'Menu' },
          },
        ],
      })
      .expect(201);

    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    expect(sent(`${TT}/v2/post/publish/creator_info/query/`)).toHaveLength(0);
    expect(sent(`${TT}/v2/post/publish/content/init/`)[0].body).toEqual({
      post_info: { title: 'Menu', description: 'Our new menu' },
      source_info: {
        source: 'PULL_FROM_URL',
        photo_cover_index: 0,
        photo_images: photos.map((p) => p.publicUrl),
      },
      post_mode: 'MEDIA_UPLOAD',
      media_type: 'PHOTO',
    });

    publishStatus = '{"status":"SEND_TO_USER_INBOX"}';
    await api.post(`/posts/${post.body.id}/sync`).expect(200);
    const target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target.status).toBe('processing');
    expect(target.lastError).toMatch(/inbox/);
  });

  it('fails a direct post whose privacy choice the creator no longer has', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Hello',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'PUBLIC_TO_EVERYONE' },
          },
        ],
      })
      .expect(201);

    privacyOptions = ['SELF_ONLY'];
    const res = await api.post(`/posts/${post.body.id}/publish`).expect(200);
    privacyOptions = ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'];
    expect(res.body[0]).toMatchObject({ status: 'failed' });
    expect(res.body[0].error).toMatch(/privacy setting/);
    expect(sent(`${TT}/v2/post/publish/video/init/`)).toHaveLength(0);
  });

  it('moves a post to the next day’s best time when TikTok’s daily cap is hit', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'One too many',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'SELF_ONLY' },
          },
        ],
      })
      .expect(201);

    videoInitError = 'spam_risk_too_many_posts';
    const res = await api.post(`/posts/${post.body.id}/publish`).expect(200);
    videoInitError = null;
    expect(res.body[0].status).toBe('scheduled');
    expect(res.body[0].error).toMatch(
      /^Creator reached TikTok’s daily posting limit, so we moved this post to \w{3} \d{1,2} \w{3}, \d{2}:\d{2} UTC\.$/,
    );

    const target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    const tomorrow = new Date(Date.now() + 86_400_000)
      .toISOString()
      .slice(0, 10);
    expect(target.status).toBe('scheduled');
    expect(target.scheduledAt.slice(0, 10)).toBe(tomorrow);
    expect(target.scheduleReason).toMatch(/\(UTC\) is .*TikTok/);
    // A daily cap isn't lost access.
    const account = await api.get(`/accounts/${tiktokId}`).expect(200);
    expect(account.body.status).toBe('active');
    await api.post(`/posts/${post.body.id}/unschedule`).expect(200);
  });

  it('deletes a post’s files from UploadThing with the post', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Temporary',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [{ accountId: tiktokId }],
      })
      .expect(201);
    await api.delete(`/posts/${post.body.id}`).expect(204);
    const [deletion] = sent(`${UT}/v6/deleteFiles`);
    expect(deletion.headers['x-uploadthing-api-key']).toBe('sk_test_fake');
    expect(deletion.body).toMatchObject({ customIds: [video.path] });
  });

  it('shows the account’s followers, likes and videos', async () => {
    const res = await api.get(`/tiktok/accounts/${tiktokId}/stats`).expect(200);
    expect(res.body).toEqual({
      stats: { followers: 51234, following: 80, likes: 1200000, videos: 240 },
      collab: true,
    });
    const [call] = sent(`${TT}/v2/user/info/`);
    expect(call.url.searchParams.get('fields')).toBe(
      'follower_count,following_count,likes_count,video_count',
    );
  });

  it('tracks the account’s followers over time for the audience report', async () => {
    const audience = t.app.get(AudienceService);
    expect(await audience.collectDue(owner.workspaceId)).toBe(1);
    // Read a few times a day at most.
    expect(await audience.collectDue(owner.workspaceId)).toBe(0);

    // A day-old reading, so the report can show growth.
    await t.dataSource.query(
      `INSERT INTO account_stat_snapshots ("accountId", "capturedAt", followers, following, posts, likes)
       VALUES ($1, now() - interval '1 day', 50000, 80, 230, 1100000)`,
      [tiktokId],
    );
    const res = await api.get('/analytics/audience?days=30').expect(200);
    const row = res.body.accounts.find(
      (a: { accountId: string }) => a.accountId === tiktokId,
    );
    expect(row).toMatchObject({
      supported: true,
      latest: { followers: 51234, following: 80, posts: 240, likes: 1200000 },
      change: { followers: 1234, posts: 10, likes: 100000 },
    });
    expect(row.series.map((p: { followers: number }) => p.followers)).toEqual([
      50000, 51234,
    ]);
    expect(res.body.totals).toMatchObject({
      followers: 51234,
      followersChange: 1234,
    });
  });

  it('lists trending Commercial Music Library tracks with the app token', async () => {
    const res = await api
      .get('/tiktok/music?genre=R%26B%2FSOUL&countryCode=gb&dateRange=30DAY')
      .expect(200);
    expect(res.body).toMatchObject({
      available: true,
      genre: 'R&B/SOUL',
      countryCode: 'GB',
      dateRange: '30DAY',
    });
    expect(res.body.genres).toContainEqual({
      value: 'R&B/SOUL',
      label: 'R&B/Soul',
    });
    expect(res.body.tracks).toEqual([
      {
        id: '7584036660708460560',
        title: 'Sunset in Girona',
        artist: 'Noah Preminger & Max Light',
        durationSec: 281,
        thumbnailUrl: 'https://p16.tiktokcdn.com/thumb.jpeg',
        genres: ['JAZZ'],
        rank: 1,
        // 9th three days ago, 1st now.
        rankChange: 8,
        history: [9, null, 1],
        trendingClip: {
          id: '7584037896080918529',
          previewUrl: 'https://sf16.tiktokcdn.com/trend',
          durationSec: 19,
        },
        fullClip: {
          id: '7584037896080902145',
          previewUrl: 'https://sf16.tiktokcdn.com/full',
          durationSec: 281,
        },
      },
      expect.objectContaining({ rank: 2, fullClip: null, rankChange: null }),
    ]);
    const [call] = sent(`${TT}/v2/discovery/cml/trending_list/`);
    expect(call.headers.authorization).toBe('Bearer clt.app-token');
    expect(call.url.search).toBe(
      '?genre=R%26B%2FSOUL&country_code=GB&date_range=30DAY',
    );

    // Cached: popular tracks change daily, and TikTok allows 50 calls a minute.
    await api
      .get('/tiktok/music?genre=R%26B%2FSOUL&countryCode=GB&dateRange=30DAY')
      .expect(200);
    expect(sent(`${TT}/v2/discovery/cml/trending_list/`)).toHaveLength(1);

    await api.get('/tiktok/music?genre=NOT_A_GENRE').expect(400);
  });

  it('says when the music library isn’t enabled for the app', async () => {
    cmlError = 'scope_not_authorized';
    const res = await api.get('/tiktok/music?countryCode=FR').expect(200);
    cmlError = null;
    expect(res.body).toMatchObject({ available: false, tracks: [] });
    expect(res.body.reason).toMatch(/Commercial Music Library/);
  });

  it('direct-posts a public collab video with a cover frame and a track', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Behind the scenes',
        media: [
          {
            path: video.path,
            contentType: 'video/mp4',
            size: 5_000_000,
            durationSec: 30,
          },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: {
              mode: 'direct',
              privacyLevel: 'PUBLIC_TO_EVERYONE',
              allowComment: true,
              coverTimestampMs: 2500,
              music: {
                clipId: '7584037896080918529',
                clip: 'trending',
                title: 'Sunset in Girona',
                artist: 'Noah Preminger & Max Light',
                durationSec: 19,
              },
              collabInvitees: ['creator_a', 'creator_b'],
            },
          },
        ],
      })
      .expect(201);
    expect(post.body.targets[0].options.music).toEqual({
      clipId: '7584037896080918529',
      clip: 'trending',
      title: 'Sunset in Girona',
      artist: 'Noah Preminger & Max Light',
      durationSec: 19,
    });

    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    expect(sent(`${TT}/v2/post/publish/video/init/`)[0].body).toMatchObject({
      post_info: {
        privacy_level: 'PUBLIC_TO_EVERYONE',
        video_cover_timestamp_ms: 2500,
        music_sound_info: { music_sound_id: '7584037896080918529' },
        collab: { invitee_username: ['creator_a', 'creator_b'] },
      },
    });

    publishStatus =
      '{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7710653620466781441]}';
    await api.post(`/posts/${post.body.id}/sync`).expect(200);
    const target = (await api.get(`/posts/${post.body.id}`)).body.targets[0];
    expect(target.platformPostId).toBe('7710653620466781441');

    const invitees = await api
      .get(
        `/tiktok/accounts/${tiktokId}/collab/videos/${target.platformPostId}/invitees`,
      )
      .expect(200);
    expect(invitees.body).toEqual([
      { username: 'creator_a', status: 'accepted' },
      { username: 'creator_b', status: 'pending' },
    ]);
    expect(sent(`${TT}/v2/collab/invitation/status/get/`)[0].body).toEqual({
      item_id: '7710653620466781441',
    });
  });

  it('only allows music and collabs where TikTok takes them', async () => {
    const video = await upload('video/mp4');
    const media = [
      {
        path: video.path,
        contentType: 'video/mp4',
        size: 5_000_000,
        durationSec: 10,
      },
    ];
    const scheduledAt = new Date(Date.now() + 3_600_000).toISOString();
    const create = (options: unknown) =>
      api.post('/posts').send({
        body: 'x',
        media,
        scheduledAt,
        targets: [{ accountId: tiktokId, options }],
      });
    const music = { clipId: '1', clip: 'full', title: 'T', artist: 'A' };

    const inbox = await create({ mode: 'inbox', music }).expect(400);
    expect(inbox.body.message.join(' ')).toMatch(
      /only to videos posted directly/,
    );

    const friends = await create({
      mode: 'direct',
      privacyLevel: 'SELF_ONLY',
      collabInvitees: ['creator_a'],
    }).expect(400);
    expect(friends.body.message.join(' ')).toMatch(/Collab videos are public/);

    await create({
      mode: 'direct',
      privacyLevel: 'PUBLIC_TO_EVERYONE',
      collabInvitees: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `${x}${x}`),
    }).expect(400);
    await create({
      mode: 'direct',
      privacyLevel: 'PUBLIC_TO_EVERYONE',
      collabInvitees: ['@with_at'],
    }).expect(400);
    await create({
      mode: 'direct',
      privacyLevel: 'SELF_ONLY',
      coverTimestampMs: 60_000,
    }).expect(400);
    await create({
      mode: 'direct',
      privacyLevel: 'SELF_ONLY',
      music: { ...music, clipId: '-1' },
    }).expect(400);

    // Checked again at publish time: own username, and TikTok's eligibility.
    const self = await api
      .post('/posts')
      .send({
        body: 'x',
        media,
        targets: [
          {
            accountId: tiktokId,
            options: {
              mode: 'direct',
              privacyLevel: 'PUBLIC_TO_EVERYONE',
              collabInvitees: ['Creator'],
            },
          },
        ],
      })
      .expect(201);
    const res = await api.post(`/posts/${self.body.id}/publish`).expect(200);
    expect(res.body[0].error).toMatch(/your own TikTok account/);

    collabEligibility = { collab_access: false, collab_limit_reached: false };
    const small = await api
      .post('/posts')
      .send({
        body: 'x',
        media,
        targets: [
          {
            accountId: tiktokId,
            options: {
              mode: 'direct',
              privacyLevel: 'PUBLIC_TO_EVERYONE',
              collabInvitees: ['creator_a'],
            },
          },
        ],
      })
      .expect(201);
    const denied = await api
      .post(`/posts/${small.body.id}/publish`)
      .expect(200);
    collabEligibility = { collab_access: true, collab_limit_reached: false };
    expect(denied.body[0].error).toMatch(/50,000 followers/);
    expect(sent(`${TT}/v2/post/publish/video/init/`)).toHaveLength(0);
  });

  it('sets the photo cover', async () => {
    const photos = [await upload('image/jpeg'), await upload('image/jpeg')];
    const post = await api
      .post('/posts')
      .send({
        body: 'Pick the second',
        media: photos.map((p) => ({
          path: p.path,
          contentType: 'image/jpeg',
          size: 300_000,
        })),
        targets: [
          {
            accountId: tiktokId,
            options: {
              mode: 'direct',
              privacyLevel: 'PUBLIC_TO_EVERYONE',
              photoCoverIndex: 1,
              autoAddMusic: true,
            },
          },
        ],
      })
      .expect(201);
    await api.post(`/posts/${post.body.id}/publish`).expect(200);
    expect(sent(`${TT}/v2/post/publish/content/init/`)[0].body).toMatchObject({
      post_info: { privacy_level: 'PUBLIC_TO_EVERYONE', auto_add_music: true },
      source_info: { photo_cover_index: 1 },
      post_mode: 'DIRECT_POST',
    });
  });

  it('checks invitee usernames and answers invitations for a connected creator', async () => {
    const base = `/tiktok/accounts/${tiktokId}/collab`;
    expect(
      (await api.get(`${base}/usernames/@creator_a`).expect(200)).body,
    ).toEqual({ username: 'creator_a', valid: true });
    expect(
      (await api.get(`${base}/usernames/nobody_here`).expect(200)).body.valid,
    ).toBe(false);
    // Not a TikTok username at all: answered without asking TikTok.
    expect(
      (await api.get(`${base}/usernames/a b`).expect(200)).body.valid,
    ).toBe(false);

    const list = await api.get(`${base}/invitations`).expect(200);
    expect(list.body).toEqual([
      {
        itemId: '7710653620466781441',
        from: 'friend',
        videoUrl: 'https://www.tiktok.com/@friend/video/7710653620466781441',
        status: 'pending',
      },
    ]);
    const answer = await api
      .post(`${base}/invitations/7710653620466781441/respond`)
      .send({ accept: true })
      .expect(200);
    expect(answer.body).toEqual({ status: 'accepted' });
    expect(
      sent(`${TT}/v2/post/publish/collab/invitation/respond/`)[0].body,
    ).toEqual({
      item_id: '7710653620466781441',
      invitation_decision: 0,
    });

    await api.post(`${base}/posts/7710653620466781441/leave`).expect(204);
    await api.post(`${base}/posts/not-an-id/leave`).expect(400);
  });

  it('settles a post from a signed status webhook', async () => {
    const video = await upload('video/mp4');
    const post = await api
      .post('/posts')
      .send({
        body: 'Webhook',
        media: [
          { path: video.path, contentType: 'video/mp4', size: 5_000_000 },
        ],
        targets: [
          {
            accountId: tiktokId,
            options: { mode: 'direct', privacyLevel: 'SELF_ONLY' },
          },
        ],
      })
      .expect(201);
    await api.post(`/posts/${post.body.id}/publish`).expect(200);

    const event = {
      client_key: 'test-client-key',
      event: 'post.publish.complete',
      create_time: Math.floor(Date.now() / 1000),
      user_openid: OPEN_ID,
      content: JSON.stringify({
        publish_id: 'v_pub_url~v2.1',
        publish_type: 'DIRECT_PUBLISH',
      }),
    };
    const hook = (body: unknown, signature: string) =>
      t.http
        .post('/api/webhooks/tiktok')
        .set('content-type', 'application/json')
        .set('TikTok-Signature', signature)
        .send(typeof body === 'string' ? body : JSON.stringify(body));

    const forged = signed(event, 'wrong-secret');
    await hook(forged.raw, forged.signature).expect(401);
    const stale = signed(event, undefined, Date.now() - 10 * 60_000);
    await hook(stale.raw, stale.signature).expect(401);
    const other = signed({ ...event, client_key: 'someone-else' });
    await hook(other.raw, other.signature).expect(401);

    publishStatus = '{"status":"PUBLISH_COMPLETE"}';
    const good = signed(event);
    await hook(good.raw, good.signature).expect(200);
    expect(
      (await api.get(`/posts/${post.body.id}`)).body.targets[0].status,
    ).toBe('published');
  });

  it('marks the account for reconnecting when the creator removes access in TikTok', async () => {
    const removed = signed({
      client_key: 'test-client-key',
      event: 'authorization.removed',
      create_time: Math.floor(Date.now() / 1000),
      user_openid: OPEN_ID,
      content: '{"reason":1}',
    });
    await t.http
      .post('/api/webhooks/tiktok')
      .set('content-type', 'application/json')
      .set('TikTok-Signature', removed.signature)
      .send(removed.raw)
      .expect(200);
    const account = await api.get(`/accounts/${tiktokId}`).expect(200);
    expect(account.body.status).toBe('needs_reconnect');
    await t.dataSource.query(
      `UPDATE social_accounts SET status = 'active', "lastError" = NULL WHERE id = $1`,
      [tiktokId],
    );
  });

  it('refreshes an expired access token before calling TikTok', async () => {
    const sessions = t.app.get(ProviderSessionsService);
    const key = `tiktok:${OPEN_ID}`;
    const tokens = await sessions.load<Record<string, unknown>>(key);
    await sessions.save(key, 'tiktok' as never, { ...tokens, expiresAt: 0 });

    await api.get(`/accounts/${tiktokId}/creator-info`).expect(200);
    const refresh = sent(`${TT}/v2/oauth/token/`).map(
      (c) => new URLSearchParams(c.body as string),
    );
    expect(refresh[0].get('grant_type')).toBe('refresh_token');
    expect(refresh[0].get('refresh_token')).toBe('rft.refresh-token');
  });

  it('revokes TikTok access when the account is disconnected', async () => {
    await api.delete(`/accounts/${tiktokId}`).expect(204);
    expect(sent(`${TT}/v2/oauth/revoke/`)).toHaveLength(1);
    const rows = await t.dataSource.query(
      `SELECT 1 FROM provider_sessions WHERE key = $1`,
      [`tiktok:${OPEN_ID}`],
    );
    expect(rows).toHaveLength(0);
  });
});
