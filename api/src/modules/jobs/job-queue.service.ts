import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Inngest } from 'inngest';
import type { EnvironmentVariables } from '../../config/env.validation.js';

/** A target was scheduled or moved: publish it at `at`. */
export const TARGET_SCHEDULED = 'aby/post-target.scheduled';
/** A platform took a post to finish on its own time (TikTok): check on it. */
export const TARGET_PROCESSING = 'aby/post-target.processing';
/** An account was connected or reconnected: read its followers now. */
export const ACCOUNT_CONNECTED = 'aby/account.connected';
/** Fill one workspace's calendar up to its autopilot horizon. */
export const AUTOPILOT_RUN = 'aby/autopilot.run';

export interface TargetScheduledData {
  targetId: string;
  /** ISO time the target is due. */
  at: string;
}

export interface TargetProcessingData {
  targetId: string;
  /** Checks per account are limited, to stay inside the platform's rate limit. */
  accountId: string;
}

export interface AccountConnectedData {
  accountId: string;
}

export interface AutopilotRunData {
  workspaceId: string;
}

/**
 * The Inngest client, and the events the rest of the app sends. Sending
 * never fails a request: the catch-up sweep publishes anything an event
 * missed, so a lost event only costs a few minutes.
 */
@Injectable()
export class JobQueue {
  private readonly logger = new Logger(JobQueue.name);
  /** Null when Inngest isn't set up (local development without the Dev Server, tests). */
  readonly client: Inngest | null;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    const signingKey =
      config.get('INNGEST_SIGNING_KEY', { infer: true }) || undefined;
    const eventKey =
      config.get('INNGEST_EVENT_KEY', { infer: true }) || undefined;
    const dev = config.get('INNGEST_DEV', { infer: true }) || undefined;
    this.client =
      signingKey || dev
        ? new Inngest({
            id: 'aby-socials-api',
            signingKey,
            eventKey,
            ...(dev && { isDev: true }),
          })
        : null;
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  /** Asks Inngest to publish each target at its time. */
  async targetsScheduled(
    targets: { id: string; scheduledAt: Date | null }[],
  ): Promise<void> {
    const due = targets.filter(
      (t): t is { id: string; scheduledAt: Date } => t.scheduledAt !== null,
    );
    if (!this.client || due.length === 0) return;
    await this.send(
      due.map((t) => {
        const data: TargetScheduledData = {
          targetId: t.id,
          at: t.scheduledAt.toISOString(),
        };
        // Same target and time → same event id, which Inngest sends once.
        return { name: TARGET_SCHEDULED, id: `${t.id}:${data.at}`, data };
      }),
    );
  }

  /** Asks Inngest to follow a post the platform is still processing. */
  async targetProcessing(
    target: { id: string; accountId: string },
    sentAt: Date,
  ): Promise<boolean> {
    if (!this.client) return false;
    const data: TargetProcessingData = {
      targetId: target.id,
      accountId: target.accountId,
    };
    return this.send([
      {
        name: TARGET_PROCESSING,
        id: `${target.id}:${sentAt.toISOString()}`,
        data,
      },
    ]);
  }

  /** Asks Inngest to read a newly connected account's followers. */
  async accountConnected(accountId: string): Promise<boolean> {
    if (!this.client) return false;
    const data: AccountConnectedData = { accountId };
    return this.send([{ name: ACCOUNT_CONNECTED, data }]);
  }

  /** Starts an autopilot run in the background. False when Inngest isn't set up. */
  async autopilotRun(workspaceId: string): Promise<boolean> {
    if (!this.client) return false;
    const data: AutopilotRunData = { workspaceId };
    return this.send([{ name: AUTOPILOT_RUN, data }]);
  }

  private async send(
    events: { name: string; id?: string; data: object }[],
  ): Promise<boolean> {
    try {
      await this.client!.send(events);
      return true;
    } catch (error) {
      this.logger.warn(
        `Sending ${events.length} event(s) to Inngest failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
