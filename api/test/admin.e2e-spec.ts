import {
  signUp,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './support/test-app.js';

/** The admin dashboard, platform roles, page views and support tickets. */
let t: TestApp;
let boss: SignedUp;
let alice: SignedUp;
let bob: SignedUp;

const as = (who: SignedUp) => ({
  get: (path: string) => t.http.get(`/api${path}`).set(who.auth),
  post: (path: string) => t.http.post(`/api${path}`).set(who.auth),
  patch: (path: string) => t.http.patch(`/api${path}`).set(who.auth),
});

const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1';
const visit = (
  path: string,
  ip = '203.0.113.7',
  extra: Record<string, string> = {},
) =>
  t.http
    .post('/api/visits')
    .set({
      'x-visit-key': 'visit-key',
      'x-visitor-ip': ip,
      'x-visitor-ua': UA,
      'x-visitor-country': 'ug',
      ...extra,
    })
    .send({ path, referrer: 'https://www.google.com/search?q=aby' });

beforeAll(async () => {
  t = await startTestApp();
  boss = await signUp(t.http, 'Boss', 'Boss@Example.com');
  alice = await signUp(t.http, 'Alice');
  bob = await signUp(t.http, 'Bob');
}, 60_000);
afterAll(() => t?.close());

describe('Admin', () => {
  it('knows the super admin from SUPER_ADMIN_EMAIL, whatever the case', async () => {
    expect((await as(boss).get('/me')).body.user.platformRole).toBe(
      'super_admin',
    );
    expect((await as(alice).get('/me')).body.user.platformRole).toBe('user');
  });

  it('hides the admin area from everyone else', async () => {
    await as(alice).get('/admin/overview').expect(404);
    await t.http.get('/api/admin/overview').expect(401);
  });

  it('lets only the super admin make or remove admins', async () => {
    const list = await as(boss)
      .get(`/admin/users?search=${encodeURIComponent('alice')}`)
      .expect(200);
    const aliceId = list.body.items[0].id;
    const bossId = (await as(boss).get('/admin/users?search=boss')).body
      .items[0].id;

    const made = await as(boss)
      .patch(`/admin/users/${aliceId}/role`)
      .send({ role: 'admin' })
      .expect(200);
    expect(made.body).toMatchObject({ platformRole: 'admin', workspaces: 1 });
    expect((await as(alice).get('/me')).body.user.platformRole).toBe('admin');

    // An admin sees the dashboard but can't hand out roles.
    await as(alice).get('/admin/overview').expect(200);
    const bobId = (await as(alice).get('/admin/users?search=bob')).body.items[0]
      .id;
    await as(alice)
      .patch(`/admin/users/${bobId}/role`)
      .send({ role: 'admin' })
      .expect(404);
    // The super admin can't be demoted.
    await as(boss)
      .patch(`/admin/users/${bossId}/role`)
      .send({ role: 'user' })
      .expect(400);
    await as(boss)
      .patch(`/admin/users/${aliceId}/role`)
      .send({ role: 'super_admin' })
      .expect(400);
  });

  it('counts page views without cookies, ignoring bots and private paths', async () => {
    await visit('/').expect(204);
    await visit('/pricing?ref=x').expect(204);
    await visit(`/w/${alice.workspaceId}/calendar`).expect(204);
    await visit('/', '198.51.100.9').expect(204);
    await visit('/bff/me').expect(204);
    await visit('/', '203.0.113.7', { 'x-visitor-ua': 'Googlebot/2.1' }).expect(
      204,
    );
    await t.http
      .post('/api/visits')
      .set({ 'x-visit-key': 'wrong' })
      .send({ path: '/' })
      .expect(401);

    const res = await as(boss).get('/admin/overview?days=7').expect(200);
    expect(res.body.visits).toMatchObject({ views: 4, visitors: 2 });
    expect(res.body.visits.topPages).toEqual(
      expect.arrayContaining([
        { path: '/', views: 2 },
        { path: '/pricing', views: 1 },
        { path: '/w/:id/calendar', views: 1 },
      ]),
    );
    expect(res.body.visits.referrers).toEqual([
      { host: 'google.com', views: 4 },
    ]);
    expect(res.body.visits.countries).toEqual([{ country: 'UG', views: 4 }]);
    expect(res.body.visits.devices).toEqual([{ device: 'mobile', views: 4 }]);
    expect(res.body.visits.perDay).toHaveLength(8);
    expect(res.body.users).toMatchObject({ total: 3, new: 3, admins: 1 });
    expect(res.body.users.signups.at(-1).value).toBe(3);
    expect(res.body.subscriptions).toEqual({ available: false });
    const ws = await as(boss).get('/admin/workspaces?limit=10').expect(200);
    expect(ws.body.total).toBe(3);
    expect(ws.body.items[0]).toMatchObject({
      members: 1,
      accounts: 0,
      scheduled: 0,
    });
  });

  it('runs a support ticket from question to answer', async () => {
    await as(bob)
      .post('/support/tickets')
      .send({ subject: 'Hi', category: 'nope', body: 'short' })
      .expect(400);
    const opened = await as(bob)
      .post('/support/tickets')
      .send({
        subject: 'TikTok post stuck',
        category: 'publishing',
        body: 'My video has been processing for an hour.',
      })
      .expect(201);
    expect(opened.body).toMatchObject({ status: 'open', messages: 1 });
    const id = opened.body.id;

    // Other people can't see it; admins can.
    await as(alice).get(`/support/tickets/${id}`).expect(404);
    const queue = await as(alice).get('/admin/tickets?status=open').expect(200);
    expect(queue.body.items[0]).toMatchObject({ id, user: { name: 'Bob' } });

    const answered = await as(alice)
      .post(`/admin/tickets/${id}/replies`)
      .send({ body: 'TikTok is still reviewing it. It should appear soon.' })
      .expect(201);
    expect(answered.body).toMatchObject({ status: 'pending', messages: 2 });

    const mine = await as(bob).get(`/support/tickets/${id}`).expect(200);
    expect(mine.body.thread[1]).toMatchObject({
      fromStaff: true,
      author: 'Aby Socials support',
    });
    await as(bob)
      .post(`/support/tickets/${id}/replies`)
      .send({ body: 'It’s live now, thanks.' })
      .expect(201);
    expect((await as(bob).get(`/support/tickets/${id}`)).body.status).toBe(
      'open',
    );
    await as(bob).patch(`/support/tickets/${id}/close`).expect(200);
    await as(alice)
      .patch(`/admin/tickets/${id}/status`)
      .send({ status: 'resolved' })
      .expect(200);

    const overview = await as(boss).get('/admin/overview').expect(200);
    expect(overview.body.tickets).toMatchObject({ total: 1, open: 0 });
  });

  it('charts a workspace’s engagement per day', async () => {
    const res = await as(alice)
      .get(`/workspaces/${alice.workspaceId}/analytics/trend?days=7`)
      .expect(200);
    expect(res.body).toHaveLength(8);
    expect(res.body[0]).toEqual({
      date: expect.any(String),
      posts: 0,
      engagement: 0,
      views: 0,
    });
  });
});
