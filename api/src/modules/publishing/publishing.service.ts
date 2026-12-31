import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  errorMessage,
  errorMessages,
} from '../../common/http/error-message.js';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import type { Platform } from '../../common/enums/platform.enum.js';
import { PlatformApiError } from '../../common/http/http-client.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountStatus } from '../accounts/enums/account-status.enum.js';
import { IntegrationsRegistry } from '../integrations/integrations.registry.js';
import { JobQueue } from '../jobs/job-queue.service.js';
import { PostTarget } from '../posts/entities/post-target.entity.js';
import { TargetStatus } from '../posts/enums/post-status.enum.js';
import { EDITABLE_STATUSES, PostsService } from '../posts/posts.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';
import { describeMoment } from '../scheduling/time-zone.js';

const MAX_ATTEMPTS = 3;
const BATCH_SIZE = 20;
/** A target stuck in `publishing` this long was interrupted mid-send. */
const STUCK_AFTER_MINUTES = 10;
/**
 * With Inngest, each processing target is followed by its own job for about
 * an hour (check-publish); the sweep takes over after that.
 */
export const FOLLOWED_FOR_MINUTES = 70;
/** How long to keep checking a platform's asynchronous publish (TikTok inbox drafts). */
const PROCESSING_WINDOW_DAYS = 7;
/**
 * A scheduled post this late is held back instead of going out at a random
 * later time (e.g. after an outage): it's marked missed for a person to
 * publish now or move.
 */
export const MISSED_AFTER_MINUTES = 60;
export const MISSED_MESSAGE =
  'This post didn’t go out at its scheduled time, so we held it back rather than post it late. Publish it now or choose a new time.';

export interface PublishOutcome {
  targetId: string;
  status: TargetStatus;
  error?: string;
}

/**
 * Sends targets to their platforms. Every send starts by atomically
 * "claiming" rows (status → publishing) with `FOR UPDATE SKIP LOCKED`, so two
 * schedulers, or a scheduler and a "publish now" click, can never post the
 * same target twice.
 */
@Injectable()
export class PublishingService {
  private readonly logger = new Logger(PublishingService.name);

  constructor(
    @InjectRepository(PostTarget)
    private readonly targets: Repository<PostTarget>,
    private readonly accounts: AccountsService,
    private readonly posts: PostsService,
    private readonly registry: IntegrationsRegistry,
    private readonly scheduling: SchedulingService,
    private readonly jobs: JobQueue,
  ) {}

  /**
   * The catch-up sweep: publishes every target whose time has come within
   * the last hour (anything Inngest's on-time run didn't get to).
   */
  async publishDue(): Promise<PublishOutcome[]> {
    const ids = await this.claim(
      `"status" = 'scheduled' AND "scheduledAt" <= now()
       AND "scheduledAt" > now() - make_interval(mins => ${MISSED_AFTER_MINUTES})`,
    );
    return this.publishClaimed(ids);
  }

  /**
   * Publishes one target at its time (the Inngest run that slept until it).
   * Does nothing when it was moved, unscheduled, deleted or already sent.
   */
  async publishScheduled(targetId: string): Promise<PublishOutcome | null> {
    const ids = await this.claim(
      `"id" = $1 AND "status" = 'scheduled'
       AND "scheduledAt" <= now() + interval '1 minute'
       AND "scheduledAt" > now() - make_interval(mins => ${MISSED_AFTER_MINUTES})`,
      [targetId],
    );
    const [outcome] = await this.publishClaimed(ids);
    return outcome ?? null;
  }

  /**
   * Holds back scheduled targets more than an hour past their time, so a
   * person decides whether a late post still makes sense.
   */
  async markMissed(): Promise<number> {
    const result = await this.targets
      .createQueryBuilder()
      .update()
      .set({ status: TargetStatus.Failed, lastError: MISSED_MESSAGE })
      .where('status = :status', { status: TargetStatus.Scheduled })
      .andWhere(`"scheduledAt" <= now() - make_interval(mins => :mins)`, {
        mins: MISSED_AFTER_MINUTES,
      })
      .execute();
    return result.affected ?? 0;
  }

  /**
   * Publishes a post's unpublished targets immediately. Each account is
   * independent: one that isn't ready (or fails) doesn't stop the others.
   */
  async publishNow(
    workspaceId: string,
    postId: string,
  ): Promise<PublishOutcome[]> {
    // Scoped lookup: a post from another workspace is "not found".
    const post = await this.posts.findOne(workspaceId, postId);
    const pending = post.targets.filter((t) =>
      EDITABLE_STATUSES.includes(t.status),
    );
    const ready: string[] = [];
    const notReady: PublishOutcome[] = [];
    const problems: string[] = [];
    for (const target of pending) {
      try {
        this.posts.assertReady(post, [target]);
        ready.push(target.id);
      } catch (error) {
        const messages = errorMessages(error);
        problems.push(...messages);
        const message = messages.join(' ');
        await this.targets.update(target.id, { lastError: message });
        notReady.push({
          targetId: target.id,
          status: target.status,
          error: message,
        });
      }
    }
    if (ready.length === 0 && problems.length > 0) {
      throw new BadRequestException(problems);
    }
    const ids = await this.claim(
      `"postId" = $1 AND "id" = ANY($2::uuid[]) AND "status" IN ('draft', 'scheduled', 'failed')`,
      [postId, ready],
    );
    return [...(await this.publishClaimed(ids)), ...notReady];
  }

  /**
   * Fails targets left in `publishing` by a crash. They are not retried
   * automatically: the platform may have received the post before the crash.
   */
  async failStuck(): Promise<number> {
    const result = await this.targets
      .createQueryBuilder()
      .update()
      .set({
        status: TargetStatus.Failed,
        lastError:
          'Publishing was interrupted. It may already be live, so check the platform before you try again.',
      })
      .where('status = :status', { status: TargetStatus.Publishing })
      .andWhere(`"updatedAt" < now() - make_interval(mins => :mins)`, {
        mins: STUCK_AFTER_MINUTES,
      })
      .execute();
    return result.affected ?? 0;
  }

  /**
   * Asks platforms how their asynchronous publishes went: all processing
   * targets (scheduler), or one post's (the post page, which also works
   * where the scheduler doesn't run).
   */
  async syncProcessing(
    scope: { workspaceId: string; postId: string } | null = null,
  ): Promise<PublishOutcome[]> {
    if (scope) await this.posts.findOne(scope.workspaceId, scope.postId);
    // Recent sends have their own check-publish job; the sweep checks the rest.
    const followed = !scope && this.jobs.enabled;
    const processing = await this.targets.find({
      where: {
        status: TargetStatus.Processing,
        ...(scope && { postId: scope.postId }),
        ...(followed && {
          publishedAt: LessThan(
            new Date(Date.now() - FOLLOWED_FOR_MINUTES * 60_000),
          ),
        }),
      },
      relations: { account: true },
      take: scope ? undefined : BATCH_SIZE * 5,
    });
    const outcomes: PublishOutcome[] = [];
    for (const target of processing) {
      outcomes.push(await this.syncOne(target));
    }
    return outcomes;
  }

  /**
   * One check-publish step: asks the platform about a processing target.
   * Null once it's no longer processing (settled, or changed by a person).
   */
  async checkProcessing(targetId: string): Promise<TargetStatus | null> {
    const target = await this.targets.findOne({
      where: { id: targetId, status: TargetStatus.Processing },
      relations: { account: true },
    });
    if (!target) return null;
    const { status } = await this.syncOne(target);
    return status === TargetStatus.Processing ? status : null;
  }

  /** A platform's webhook reported news about a publish: check it now instead of at the next sweep. */
  async syncPublish(
    platform: Platform,
    publishId: string,
  ): Promise<PublishOutcome[]> {
    const targets = await this.targets.find({
      where: {
        externalId: publishId,
        status: TargetStatus.Processing,
        account: { platform },
      },
      relations: { account: true },
    });
    const outcomes: PublishOutcome[] = [];
    for (const target of targets) outcomes.push(await this.syncOne(target));
    return outcomes;
  }

  /** The platform took a published post out of public view (removed, made private, moderated). */
  async noteNoLongerPublic(
    platform: Platform,
    externalId: string,
  ): Promise<number> {
    const targets = await this.targets.find({
      where: {
        externalId,
        status: TargetStatus.Published,
        account: { platform },
      },
      relations: { account: true },
    });
    for (const target of targets) {
      await this.targets.update(target.id, {
        lastError: `This post is no longer public on ${this.registry.get(platform).displayName}. It may have been removed, made private, or taken down by moderation.`,
      });
    }
    return targets.length;
  }

  private async syncOne(target: PostTarget): Promise<PublishOutcome> {
    const provider = this.registry.get(target.account.platform);
    const done = (status: TargetStatus, error?: string) => ({
      targetId: target.id,
      status,
      ...(error && { error }),
    });
    if (!provider.checkPublish || !target.externalId) {
      await this.targets.update(target.id, { status: TargetStatus.Published });
      return done(TargetStatus.Published);
    }
    try {
      const check = await provider.checkPublish(
        await this.accounts.getCredentials(target.accountId),
        target.externalId,
        { options: target.options, publishedAt: target.publishedAt },
      );
      const expired =
        (target.publishedAt?.getTime() ?? 0) <
        Date.now() - PROCESSING_WINDOW_DAYS * 86_400_000;

      if (check.state === 'published') {
        await this.targets.update(target.id, {
          status: TargetStatus.Published,
          externalId: check.externalId ?? target.externalId,
          externalUrl: check.externalUrl ?? target.externalUrl,
          lastError: null,
        });
        return done(TargetStatus.Published);
      }
      if (check.state === 'failed') {
        await this.targets.update(target.id, {
          status: TargetStatus.Failed,
          lastError: check.reason,
        });
        return done(TargetStatus.Failed, check.reason);
      }
      if (check.state === 'in_inbox' && expired) {
        // Delivered; the creator never posted it from the app, or posted it privately.
        await this.targets.update(target.id, {
          status: TargetStatus.Published,
          lastError: `Sent to the ${provider.displayName} inbox, but we couldn’t confirm it was posted.`,
        });
        return done(TargetStatus.Published);
      }
      if (expired) {
        const reason = `${provider.displayName} didn’t finish processing this post within ${PROCESSING_WINDOW_DAYS} days. Try publishing it again.`;
        await this.targets.update(target.id, {
          status: TargetStatus.Failed,
          lastError: reason,
        });
        return done(TargetStatus.Failed, reason);
      }
      const note =
        check.state === 'in_inbox'
          ? `Waiting in the ${provider.displayName} inbox: open the notification in the app to finish posting.`
          : (check.note ?? null);
      if (note !== target.lastError) {
        await this.targets.update(target.id, { lastError: note });
      }
      return done(TargetStatus.Processing);
    } catch (error) {
      await this.accounts.recordFailure(target.account, error);
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Checking ${target.id} failed: ${message}`);
      return done(TargetStatus.Processing, message);
    }
  }

  private async claim(
    where: string,
    params: unknown[] = [],
  ): Promise<string[]> {
    // Wrapped in a CTE so the driver returns plain rows (a bare UPDATE ...
    // RETURNING comes back from TypeORM as [rows, count]).
    const rows: { id: string }[] = await this.targets.query(
      `WITH claimed AS (
         UPDATE post_targets
            SET "status" = 'publishing', "attempts" = "attempts" + 1, "updatedAt" = now()
          WHERE id IN (
            SELECT id FROM post_targets
             WHERE ${where}
             ORDER BY "scheduledAt" NULLS FIRST
             LIMIT ${BATCH_SIZE}
             FOR UPDATE SKIP LOCKED)
        RETURNING id)
       SELECT id FROM claimed`,
      params,
    );
    return rows.map((r) => r.id);
  }

  /** Each target on its own: an error on one never leaves the rest claimed. */
  private async publishClaimed(ids: string[]): Promise<PublishOutcome[]> {
    const outcomes: PublishOutcome[] = [];
    for (const id of ids) {
      try {
        outcomes.push(await this.publishOne(id));
      } catch (error) {
        const message = errorMessage(error);
        this.logger.error(`Publishing ${id} broke: ${message}`);
        await this.targets
          .update(id, { status: TargetStatus.Failed, lastError: message })
          .catch(() => undefined);
        outcomes.push({
          targetId: id,
          status: TargetStatus.Failed,
          error: message,
        });
      }
    }
    return outcomes;
  }

  private async publishOne(targetId: string): Promise<PublishOutcome> {
    const target = await this.targets.findOneOrFail({
      where: { id: targetId },
      relations: { post: true, account: true },
    });
    const { account } = target;

    if (account.status === AccountStatus.NeedsReconnect) {
      return this.fail(
        target,
        `${account.handle} needs to be reconnected. Reconnect the account, then publish again.`,
        false,
      );
    }

    try {
      const provider = this.registry.get(account.platform);
      const credentials = await this.accounts.getCredentials(account.id);
      const result = await provider.publish(
        credentials,
        this.posts.publishInput(target.post, target),
      );
      const status = result.processing
        ? TargetStatus.Processing
        : TargetStatus.Published;

      await this.targets.update(target.id, {
        status,
        externalId: result.externalId,
        externalUrl: result.externalUrl ?? null,
        publishedAt: result.publishedAt,
        lastError: null,
      });
      this.logger.log(`Sent ${target.id} to ${account.platform} (${status})`);
      if (status === TargetStatus.Processing) {
        await this.jobs.targetProcessing(target, result.publishedAt);
      }
      return { targetId: target.id, status };
    } catch (error) {
      await this.accounts.recordFailure(account, error);
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Publishing ${target.id} failed: ${message}`);
      if (!(error instanceof PlatformApiError)) {
        return this.fail(target, message, false);
      }
      if (error.dailyLimitReached && target.attempts < MAX_ATTEMPTS) {
        return this.postponeToNextDay(target, message);
      }
      return this.fail(target, message, error.retryable, error.retryAfterMs);
    }
  }

  /**
   * The platform's own daily cap was hit (TikTok): move the post to the
   * account's best free time on the next day instead of failing it.
   */
  private async postponeToNextDay(
    target: PostTarget,
    message: string,
  ): Promise<PublishOutcome> {
    const slot = await this.scheduling.nextDaySlot(target.account, target.id);
    if (!slot) return this.fail(target, message, false);
    const { timeZone } = await this.scheduling.audience(
      target.account.workspaceId,
    );
    const { displayName } = this.registry.get(target.account.platform);
    const note = `${target.account.displayName || target.account.handle} reached ${displayName}’s daily posting limit, so we moved this post to ${describeMoment(slot.at, timeZone)}.`;
    await this.targets.update(target.id, {
      status: TargetStatus.Scheduled,
      scheduledAt: slot.at,
      scheduleReason: slot.reason,
      lastError: note,
    });
    await this.jobs.targetsScheduled([{ id: target.id, scheduledAt: slot.at }]);
    return { targetId: target.id, status: TargetStatus.Scheduled, error: note };
  }

  /**
   * Retryable failures go back on the schedule with backoff (2, 4, 8 min),
   * or later when the platform said how long to wait.
   */
  private async fail(
    target: PostTarget,
    message: string,
    retryable: boolean,
    retryAfterMs = 0,
  ): Promise<PublishOutcome> {
    if (retryable && target.attempts < MAX_ATTEMPTS) {
      const backoffMs = 2 ** target.attempts * 60_000;
      const scheduledAt = new Date(
        Date.now() + Math.max(backoffMs, retryAfterMs),
      );
      await this.targets.update(target.id, {
        status: TargetStatus.Scheduled,
        scheduledAt,
        lastError: message,
      });
      await this.jobs.targetsScheduled([{ id: target.id, scheduledAt }]);
      return {
        targetId: target.id,
        status: TargetStatus.Scheduled,
        error: message,
      };
    }
    await this.targets.update(target.id, {
      status: TargetStatus.Failed,
      lastError: message,
    });
    return { targetId: target.id, status: TargetStatus.Failed, error: message };
  }
}
