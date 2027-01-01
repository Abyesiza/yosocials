import { JobFunctions } from '../src/modules/jobs/job-functions.js';
import { startTestApp, type TestApp } from './support/test-app.js';

/** With Inngest set up, the API serves its background jobs at /api/inngest. */
let t: TestApp;

beforeAll(async () => {
  t = await startTestApp({
    INNGEST_SIGNING_KEY: `signkey-test-${'ab'.repeat(32)}`,
    INNGEST_EVENT_KEY: 'test-event-key',
  });
}, 60_000);

afterAll(() => t?.close());

describe('Inngest', () => {
  it('hands /api/inngest to Inngest, not the sign-in guard', async () => {
    const res = await t.http.get('/api/inngest');
    // Inngest's own answer to an unsigned request, with its SDK headers.
    expect(res.headers['x-inngest-sdk-handled']).toBeDefined();
    expect(res.status).toBe(401);
  });

  it('refuses calls that aren’t signed by Inngest', async () => {
    const res = await t.http
      .post('/api/inngest?fnId=aby-socials-api-sweep&stepId=step')
      .send({ event: {}, events: [], steps: {}, ctx: {} });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it('serves every background job, including the TikTok status follow-up', () => {
    const ids = t.app
      .get(JobFunctions)
      .all()
      .map((f) => f.id());
    expect(ids).toEqual([
      'publish-at-time',
      'check-publish',
      'sweep',
      'collect-metrics',
      'collect-audience',
      'collect-account-audience',
      'prune-page-views',
      'prune-linkedin-stats',
      'autopilot-daily',
      'autopilot-run',
    ]);
  });
});
