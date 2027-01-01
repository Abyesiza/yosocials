import { Injectable, Logger } from '@nestjs/common';
import type { InngestFunction } from 'inngest';
import { errorMessage } from '../../common/http/error-message.js';
import { AnalyticsService } from '../analytics/analytics.service.js';
import { AudienceService } from '../analytics/audience.service.js';
import { VisitsService } from '../admin/visits.service.js';
import {
  AutopilotService,
  failureNote,
  type PlanStep,
} from '../agent/autopilot.service.js';
import { PublishingService } from '../publishing/publishing.service.js';
import {
  ACCOUNT_CONNECTED,
  type AccountConnectedData,
  AUTOPILOT_RUN,
  type AutopilotRunData,
  JobQueue,
  TARGET_PROCESSING,
  TARGET_SCHEDULED,
  type TargetProcessingData,
  type TargetScheduledData,
} from './job-queue.service.js';

/** Longest single sleep; longer waits hop (Inngest plans cap how long one sleep can be). */
const MAX_SLEEP_MS = 6 * 86_400_000;
/**
 * When check-publish asks again after a send: often at first (most TikTok
 * posts finish within a minute or two), then less often. About 67 minutes
 * in all; the sweep follows anything still processing after that.
 */
const CHECK_AFTER = ['20s', '40s', '1m', '2m', '3m', '5m', '10m', '15m', '30m'];
/** Autopilot never plans more weeks than this in one run. */
const MAX_AUTOPILOT_STEPS = 10;

/**
 * Every background job, run by Inngest through /api/inngest:
 *
 * - publish-at-time: sleeps until a target's time, then publishes it.
 * - check-publish: follows a post TikTok is still processing, in place of
 *   webhooks, until it's live or failed.
 * - sweep (every 5 min): fails interrupted sends, holds back posts more than
 *   an hour late, publishes anything due that an event missed, and checks
 *   posts still processing after check-publish stopped (TikTok moderation).
 * - collect-metrics (every 30 min): reads likes, views and replies.
 * - collect-audience (every 6 hours): reads followers, following and posts per account.
 * - autopilot-daily / autopilot-run: keeps calendars planned ahead.
 */
@Injectable()
export class JobFunctions {
  private readonly logger = new Logger(JobFunctions.name);

  constructor(
    private readonly queue: JobQueue,
    private readonly publishing: PublishingService,
    private readonly analytics: AnalyticsService,
    private readonly audience: AudienceService,
    private readonly visits: VisitsService,
    private readonly autopilot: AutopilotService,
  ) {}

  all(): InngestFunction.Any[] {
    const inngest = this.queue.client;
    if (!inngest) return [];

    const publishAtTime = inngest.createFunction(
      {
        id: 'publish-at-time',
        name: 'Publish a post at its time',
        triggers: [{ event: TARGET_SCHEDULED }],
        retries: 2,
      },
      async ({ event, step }) => {
        const data = event.data as TargetScheduledData;
        // Decided once (steps are memoised): sleep to the time, or hop.
        const hop = await step.run('plan-wait', () => {
          const until = Math.min(
            Date.parse(data.at),
            Date.now() + MAX_SLEEP_MS,
          );
          return {
            until: new Date(until).toISOString(),
            final: until === Date.parse(data.at),
          };
        });
        await step.sleepUntil('wait-for-time', hop.until);
        if (!hop.final) {
          await step.sendEvent('keep-waiting', {
            name: TARGET_SCHEDULED,
            id: `${data.targetId}:${data.at}:${hop.until}`,
            data,
          });
          return { waiting: true };
        }
        // A no-op when the post was moved, unscheduled or deleted meanwhile.
        return step.run('publish', () =>
          this.publishing.publishScheduled(data.targetId),
        );
      },
    );

    const checkPublish = inngest.createFunction(
      {
        id: 'check-publish',
        name: 'Follow a post the platform is processing',
        triggers: [{ event: TARGET_PROCESSING }],
        // TikTok allows 30 status checks a minute per creator.
        concurrency: [{ key: 'event.data.accountId', limit: 2 }],
        retries: 2,
      },
      async ({ event, step }) => {
        const { targetId } = event.data as TargetProcessingData;
        for (const [i, wait] of CHECK_AFTER.entries()) {
          await step.sleep(`wait-${i}`, wait);
          const status = await step.run(`check-${i}`, () =>
            this.publishing.checkProcessing(targetId),
          );
          if (status === null) return { settled: true, checks: i + 1 };
        }
        return { settled: false, checks: CHECK_AFTER.length };
      },
    );

    const sweep = inngest.createFunction(
      {
        id: 'sweep',
        name: 'Catch up on due and stuck posts',
        triggers: [{ cron: '*/5 * * * *' }],
        concurrency: 1,
        retries: 1,
      },
      async ({ step }) =>
        step.run('sweep', async () => ({
          stuck: await this.guard('fail stuck', () =>
            this.publishing.failStuck(),
          ),
          missed: await this.guard('mark missed', () =>
            this.publishing.markMissed(),
          ),
          published: await this.guard(
            'publish due',
            async () => (await this.publishing.publishDue()).length,
          ),
          synced: await this.guard(
            'sync processing',
            async () => (await this.publishing.syncProcessing()).length,
          ),
        })),
    );

    const collectMetrics = inngest.createFunction(
      {
        id: 'collect-metrics',
        name: 'Collect post metrics',
        triggers: [{ cron: '*/30 * * * *' }],
        concurrency: 1,
        retries: 1,
      },
      async ({ step }) =>
        step.run('collect', async () => ({
          captured: await this.analytics.collectDue(),
        })),
    );

    const collectAudience = inngest.createFunction(
      {
        id: 'collect-audience',
        name: 'Collect account followers',
        triggers: [{ cron: '15 */6 * * *' }],
        concurrency: 1,
        retries: 1,
      },
      async ({ step }) =>
        step.run('collect', async () => ({
          accounts: await this.audience.collectDue(),
        })),
    );

    const audienceOnConnect = inngest.createFunction(
      {
        id: 'collect-account-audience',
        name: 'Read a new account’s followers',
        triggers: [{ event: ACCOUNT_CONNECTED }],
        retries: 2,
      },
      async ({ event, step }) => {
        const { accountId } = event.data as AccountConnectedData;
        return step.run('collect', async () => ({
          read: await this.audience.collectOne(accountId),
        }));
      },
    );

    const pruneVisits = inngest.createFunction(
      {
        id: 'prune-page-views',
        name: 'Delete page views older than 400 days',
        triggers: [{ cron: '30 3 * * 0' }],
        retries: 1,
      },
      async ({ step }) =>
        step.run('prune', async () => ({ deleted: await this.visits.prune() })),
    );

    const pruneLinkedIn = inngest.createFunction(
      {
        id: 'prune-linkedin-stats',
        name: 'Delete LinkedIn statistics older than a year',
        triggers: [{ cron: '45 3 * * 0' }],
        retries: 1,
      },
      async ({ step }) =>
        step.run('prune', async () => ({
          deleted: await this.analytics.pruneLinkedIn(),
        })),
    );

    const autopilotDaily = inngest.createFunction(
      {
        id: 'autopilot-daily',
        name: 'Start autopilot runs',
        triggers: [{ cron: '0 5 * * *' }],
      },
      async ({ step }) => {
        const ids = await step.run('list', () =>
          this.autopilot.enabledWorkspaceIds(),
        );
        if (ids.length === 0) return { started: 0 };
        await step.sendEvent(
          'start-runs',
          ids.map((workspaceId) => {
            const data: AutopilotRunData = { workspaceId };
            return { name: AUTOPILOT_RUN, data };
          }),
        );
        return { started: ids.length };
      },
    );

    const autopilotRun = inngest.createFunction(
      {
        id: 'autopilot-run',
        name: 'Plan a workspace ahead',
        triggers: [{ event: AUTOPILOT_RUN }],
        // One run per workspace at a time; the next waits its turn.
        concurrency: [{ key: 'event.data.workspaceId', limit: 1 }],
        retries: 3,
        onFailure: async ({ event, error }) => {
          const { workspaceId } = event.data.event.data as AutopilotRunData;
          await this.autopilot.finish(workspaceId, 0, failureNote(error));
        },
      },
      async ({ event, step }) => {
        const { workspaceId } = event.data as AutopilotRunData;
        const go = await step.run('start', () =>
          this.autopilot.start(workspaceId),
        );
        if (!go) return { planned: 0 };
        let planned = 0;
        let cursor: string | null = null;
        // One week per step: a failed week retries alone, finished weeks stay done.
        for (let i = 0; i < MAX_AUTOPILOT_STEPS && (i === 0 || cursor); i++) {
          const from: string | null = cursor;
          const result: PlanStep = await step.run(
            `plan-${from ?? 'today'}`,
            () => this.autopilot.planNext(workspaceId, from),
          );
          planned += result.planned;
          cursor = result.nextDay;
        }
        await step.run('finish', () =>
          this.autopilot.finish(workspaceId, planned),
        );
        return { planned };
      },
    );

    return [
      publishAtTime,
      checkPublish,
      sweep,
      collectMetrics,
      collectAudience,
      audienceOnConnect,
      pruneVisits,
      pruneLinkedIn,
      autopilotDaily,
      autopilotRun,
    ];
  }

  /** Runs one sweep task; its failure is logged and doesn't stop the others. */
  private async guard(
    task: string,
    run: () => Promise<number>,
  ): Promise<number | string> {
    try {
      return await run();
    } catch (error) {
      this.logger.error(`Sweep task "${task}" failed: ${errorMessage(error)}`);
      return `failed: ${errorMessage(error)}`;
    }
  }
}
