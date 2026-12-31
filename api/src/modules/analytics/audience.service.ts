import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { errorMessage } from '../../common/http/error-message.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { SocialAccount } from '../accounts/entities/social-account.entity.js';
import { AccountStatus } from '../accounts/enums/account-status.enum.js';
import { IntegrationsRegistry } from '../integrations/integrations.registry.js';
import { AccountStatSnapshot } from './entities/account-stat-snapshot.entity.js';

/** Audience numbers move slowly; reading them a few times a day is plenty. */
const MIN_INTERVAL_HOURS = 5;

export interface AudienceCounts {
  followers: number | null;
  following: number | null;
  posts: number | null;
  likes: number | null;
}

export interface AudienceAccount {
  accountId: string;
  platform: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  /** False when the platform shares no audience numbers (Discord, LinkedIn). */
  supported: boolean;
  latest: (AudienceCounts & { capturedAt: string }) | null;
  /** Change since the first reading in the period; null with fewer than 2 readings. */
  change: AudienceCounts | null;
  /** Last follower count of each day, oldest first. */
  series: { date: string; followers: number | null }[];
}

export interface AudienceReport {
  days: number;
  totals: { followers: number; followersChange: number };
  accounts: AudienceAccount[];
}

const delta = (a: number | null, b: number | null) =>
  a === null || b === null ? null : a - b;

/** Followers, following and post counts per account, tracked over time. */
@Injectable()
export class AudienceService {
  private readonly logger = new Logger(AudienceService.name);

  constructor(
    @InjectRepository(AccountStatSnapshot)
    private readonly snapshots: Repository<AccountStatSnapshot>,
    @InjectRepository(SocialAccount)
    private readonly accountsRepo: Repository<SocialAccount>,
    private readonly accounts: AccountsService,
    private readonly registry: IntegrationsRegistry,
  ) {}

  /** Reads audience numbers for active accounts not read in the last few hours. Returns how many were read. */
  async collectDue(workspaceId?: string): Promise<number> {
    const due = await this.accountsRepo
      .createQueryBuilder('a')
      .where('a.status = :active', { active: AccountStatus.Active })
      .andWhere(workspaceId ? 'a.workspaceId = :workspaceId' : 'TRUE', {
        workspaceId,
      })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM account_stat_snapshots s
          WHERE s."accountId" = a.id
            AND s."capturedAt" > now() - make_interval(hours => :hours))`,
        { hours: MIN_INTERVAL_HOURS },
      )
      .getMany();

    let read = 0;
    for (const account of due) {
      if (await this.collect(account)) read++;
    }
    return read;
  }

  /** Reads one account now (it was just connected). False when it isn't found or shares nothing. */
  async collectOne(accountId: string): Promise<boolean> {
    const account = await this.accountsRepo.findOneBy({
      id: accountId,
      status: AccountStatus.Active,
    });
    return account ? this.collect(account) : false;
  }

  private async collect(account: SocialAccount): Promise<boolean> {
    const provider = this.registry.get(account.platform);
    if (!provider.fetchAccountStats) return false;
    try {
      const stats = await provider.fetchAccountStats(
        await this.accounts.getCredentials(account.id),
      );
      const values = {
        followers: stats.followers ?? null,
        following: stats.following ?? null,
        posts: stats.posts ?? null,
        likes: stats.likes ?? null,
      };
      // Nothing to record (e.g. TikTok without user.info.stats).
      if (Object.values(values).every((v) => v === null)) return false;
      await this.snapshots.save(
        this.snapshots.create({
          accountId: account.id,
          ...values,
          raw: stats.raw,
        }),
      );
      return true;
    } catch (error) {
      await this.accounts.recordFailure(account, error);
      this.logger.warn(
        `Audience for account ${account.id} failed: ${errorMessage(error)}`,
      );
      return false;
    }
  }

  async report(workspaceId: string, days: number): Promise<AudienceReport> {
    const accounts = await this.accounts.findAll(workspaceId);
    const rows: (AccountStatSnapshot & { day: string })[] =
      await this.snapshots.query(
        `SELECT DISTINCT ON (s."accountId", date_trunc('day', s."capturedAt"))
                s."accountId", s."capturedAt", s.followers, s.following, s.posts, s.likes,
                to_char(date_trunc('day', s."capturedAt"), 'YYYY-MM-DD') AS day
           FROM account_stat_snapshots s
           JOIN social_accounts a ON a.id = s."accountId"
          WHERE a."workspaceId" = $1
            AND s."capturedAt" > now() - make_interval(days => $2)
          ORDER BY s."accountId", date_trunc('day', s."capturedAt"), s."capturedAt" DESC`,
        [workspaceId, days],
      );
    const num = (v: unknown) =>
      v === null || v === undefined ? null : Number(v);
    const byAccount = new Map<string, typeof rows>();
    for (const r of rows) {
      byAccount.set(r.accountId, [...(byAccount.get(r.accountId) ?? []), r]);
    }

    const list: AudienceAccount[] = accounts.map((a) => {
      const points = byAccount.get(a.id) ?? [];
      const first = points[0];
      const last = points.at(-1);
      const counts = (p: (typeof rows)[number]): AudienceCounts => ({
        followers: num(p.followers),
        following: num(p.following),
        posts: num(p.posts),
        likes: num(p.likes),
      });
      const now = last && counts(last);
      const then = first && counts(first);
      return {
        accountId: a.id,
        platform: a.platform,
        handle: a.handle,
        displayName: a.displayName,
        avatarUrl: a.avatarUrl,
        supported: 'fetchAccountStats' in this.registry.get(a.platform),
        latest: now
          ? { ...now, capturedAt: new Date(last.capturedAt).toISOString() }
          : null,
        change:
          now && then && points.length > 1
            ? {
                followers: delta(now.followers, then.followers),
                following: delta(now.following, then.following),
                posts: delta(now.posts, then.posts),
                likes: delta(now.likes, then.likes),
              }
            : null,
        series: points.map((p) => ({
          date: p.day,
          followers: num(p.followers),
        })),
      };
    });

    return {
      days,
      totals: {
        followers: list.reduce((n, a) => n + (a.latest?.followers ?? 0), 0),
        followersChange: list.reduce(
          (n, a) => n + (a.change?.followers ?? 0),
          0,
        ),
      },
      accounts: list,
    };
  }
}
