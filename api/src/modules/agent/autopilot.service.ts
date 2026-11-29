import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { errorMessage } from '../../common/http/error-message.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { JobQueue } from '../jobs/job-queue.service.js';
import { PostsService } from '../posts/posts.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';
import { addDays, localTime, startOfDay } from '../scheduling/time-zone.js';
import { AgentService } from './agent.service.js';
import {
  AutopilotResponseDto,
  type UpdateAutopilotDto,
} from './dto/autopilot.dto.js';
import { Autopilot } from './entities/autopilot.entity.js';

/** A run that started longer ago than this has died. */
const RUN_STALE_MS = 30 * 60_000;
/** A week whose accounts already have this share of their posts is left alone. */
const FILLED_SHARE = 0.6;
const DAY_MS = 86_400_000;

export interface PlanStep {
  /** Local day to carry on from, or null when the horizon is reached. */
  nextDay: string | null;
  planned: number;
}

/**
 * Keeps each workspace's calendar planned `weeksAhead` weeks out. A run
 * walks the weeks from today and plans those that are mostly empty, one
 * week per step, so manual posts and earlier runs are filled around rather
 * than duplicated. Everything it plans is a draft.
 */
@Injectable()
export class AutopilotService {
  private readonly logger = new Logger(AutopilotService.name);

  constructor(
    @InjectRepository(Autopilot)
    private readonly pilots: Repository<Autopilot>,
    private readonly accounts: AccountsService,
    private readonly posts: PostsService,
    private readonly scheduling: SchedulingService,
    private readonly agent: AgentService,
    private readonly jobs: JobQueue,
  ) {}

  async get(workspaceId: string): Promise<AutopilotResponseDto> {
    return this.respond(await this.pilots.findOneBy({ workspaceId }));
  }

  async update(
    workspaceId: string,
    dto: UpdateAutopilotDto,
  ): Promise<AutopilotResponseDto> {
    // Proves every account belongs to this workspace.
    await this.accounts.findMany(workspaceId, dto.accountIds);
    const existing = await this.pilots.findOneBy({ workspaceId });
    const turnedOn = dto.enabled && !existing?.enabled;
    const pilot = await this.pilots.save(
      this.pilots.merge(existing ?? this.pilots.create({ workspaceId }), {
        enabled: dto.enabled,
        brief: dto.brief,
        accountIds: [...new Set(dto.accountIds)],
        postsPerWeekPerAccount: dto.postsPerWeekPerAccount,
        weeksAhead: dto.weeksAhead,
        useTrends: dto.useTrends,
      }),
    );
    // Turning it on plans straight away, in the background where possible.
    if (turnedOn && this.jobs.enabled && !this.isRunning(pilot)) {
      await this.queue(pilot);
    }
    return this.get(workspaceId);
  }

  /** "Run now": in the background with Inngest, otherwise while the request waits. */
  async requestRun(workspaceId: string): Promise<AutopilotResponseDto> {
    const pilot = await this.pilots.findOneBy({ workspaceId });
    if (!pilot?.enabled) {
      throw new BadRequestException(
        'Turn autopilot on and save its settings first.',
      );
    }
    if (this.isRunning(pilot)) {
      throw new ConflictException(
        'Autopilot is already planning. Its drafts appear on the calendar as each week is done.',
      );
    }
    if (this.jobs.enabled) {
      await this.queue(pilot);
    } else {
      await this.runAll(workspaceId);
    }
    return this.get(workspaceId);
  }

  async enabledWorkspaceIds(): Promise<string[]> {
    const rows = await this.pilots.find({
      where: { enabled: true },
      select: { workspaceId: true },
    });
    return rows.map((r) => r.workspaceId);
  }

  /** Marks a run as started. False when autopilot is off, so there's nothing to do. */
  async start(workspaceId: string): Promise<boolean> {
    const result = await this.pilots.update(
      { workspaceId, enabled: true },
      { runningSince: new Date(), lastError: null },
    );
    return (result.affected ?? 0) > 0;
  }

  /**
   * Plans the first mostly-empty week on or after `fromDay` (today when
   * null), and says where to carry on.
   */
  async planNext(
    workspaceId: string,
    fromDay: string | null,
  ): Promise<PlanStep> {
    const pilot = await this.pilots.findOneBy({ workspaceId });
    if (!pilot?.enabled) return { nextDay: null, planned: 0 };
    const wanted = new Set(pilot.accountIds);
    const accounts = (await this.accounts.findAll(workspaceId)).filter((a) =>
      wanted.has(a.id),
    );
    if (accounts.length === 0) {
      throw new BadRequestException(
        'The accounts autopilot plans for are no longer connected. Choose accounts in the autopilot settings.',
      );
    }
    const accountIds = new Set(accounts.map((a) => a.id));
    const { timeZone } = await this.scheduling.audience(workspaceId);
    const today = localTime(new Date(), timeZone).day;
    const horizon = addDays(today, pilot.weeksAhead * 7);

    for (let day = fromDay ?? today; day < horizon;) {
      const end = [addDays(day, 7), horizon].sort()[0];
      const start = startOfDay(day, timeZone);
      const endAt = startOfDay(end, timeZone);
      const days = Math.round((endAt.getTime() - start.getTime()) / DAY_MS);
      const booked = (
        await this.posts.onCalendar(workspaceId, start, endAt)
      ).filter((t) => accountIds.has(t.accountId)).length;
      const expected =
        (pilot.postsPerWeekPerAccount * accounts.length * days) / 7;
      if (booked < expected * FILLED_SHARE) {
        const result = await this.agent.planCalendar(workspaceId, {
          brief: pilot.brief,
          accountIds: [...accountIds],
          startDate: start,
          days,
          postsPerWeekPerAccount: pilot.postsPerWeekPerAccount,
          timezone: timeZone,
          useTrends: pilot.useTrends,
          searchWeb: false,
        });
        return {
          nextDay: end < horizon ? end : null,
          planned: result.posts.length,
        };
      }
      day = end;
    }
    return { nextDay: null, planned: 0 };
  }

  async finish(
    workspaceId: string,
    planned: number,
    error: string | null = null,
  ): Promise<void> {
    await this.pilots.update(
      { workspaceId },
      {
        runningSince: null,
        lastRunAt: new Date(),
        lastRunPosts: planned,
        lastError: error,
      },
    );
  }

  /** A whole run in this process (no Inngest). */
  async runAll(workspaceId: string): Promise<number> {
    if (!(await this.start(workspaceId))) return 0;
    let planned = 0;
    let cursor: string | null = null;
    try {
      do {
        const step: PlanStep = await this.planNext(workspaceId, cursor);
        planned += step.planned;
        cursor = step.nextDay;
      } while (cursor);
      await this.finish(workspaceId, planned);
    } catch (error) {
      this.logger.warn(
        `Autopilot for ${workspaceId} stopped: ${errorMessage(error)}`,
      );
      await this.finish(workspaceId, planned, failureNote(error));
    }
    return planned;
  }

  private async queue(pilot: Autopilot): Promise<void> {
    await this.pilots.update(pilot.id, { runningSince: new Date() });
    if (!(await this.jobs.autopilotRun(pilot.workspaceId))) {
      await this.pilots.update(pilot.id, { runningSince: null });
      throw new ServiceUnavailableException(
        'We couldn’t start autopilot just now. Try again in a minute.',
      );
    }
  }

  private isRunning(pilot: Autopilot): boolean {
    return (
      pilot.runningSince !== null &&
      pilot.runningSince.getTime() > Date.now() - RUN_STALE_MS
    );
  }

  private respond(pilot: Autopilot | null): AutopilotResponseDto {
    return AutopilotResponseDto.from(pilot, {
      running: pilot ? this.isRunning(pilot) : false,
      background: this.jobs.enabled,
    });
  }
}

/** What people see when a run stops early. */
export function failureNote(error: unknown): string {
  return `Autopilot stopped before it finished: ${errorMessage(error)}`;
}
