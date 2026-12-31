import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity.js';
import { PlatformRole } from '../users/enums/platform-role.enum.js';
import { UsersService } from '../users/users.service.js';

export interface DayPoint {
  date: string;
  value: number;
}

export interface AdminOverview {
  days: number;
  users: {
    total: number;
    new: number;
    active: number;
    admins: number;
    signups: DayPoint[];
  };
  workspaces: { total: number; new: number; withAccounts: number };
  accounts: {
    total: number;
    needsReconnect: number;
    byPlatform: { platform: string; active: number; needsReconnect: number }[];
  };
  posts: {
    scheduled: number;
    drafts: number;
    published: number;
    failed: number;
    publishedPerDay: DayPoint[];
  };
  visits: {
    views: number;
    visitors: number;
    perDay: { date: string; views: number; visitors: number }[];
    topPages: { path: string; views: number }[];
    referrers: { host: string; views: number }[];
    countries: { country: string; views: number }[];
    devices: { device: string; views: number }[];
  };
  tickets: { open: number; pending: number; total: number };
  /** There's no billing yet; the dashboard says so instead of inventing numbers. */
  subscriptions: { available: false };
}

export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
  workspaces: number;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface AdminWorkspaceRow {
  id: string;
  name: string;
  createdAt: string;
  owner: string | null;
  members: number;
  accounts: number;
  scheduled: number;
  published: number;
}

const int = (v: unknown) => Number(v ?? 0);

/** Platform-wide numbers and user management, for Aby Socials admins only. */
@Injectable()
export class AdminService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    private readonly users: UsersService,
  ) {}

  async overview(days: number): Promise<AdminOverview> {
    const q = <T>(sql: string, params: unknown[] = [days]) =>
      this.db.query(sql, params) as Promise<T[]>;
    const since = `now() - make_interval(days => $1)`;
    // One row per day of the period, so charts have no gaps.
    const series = (table: string, column: string, where = 'TRUE') => `
      SELECT to_char(d, 'YYYY-MM-DD') AS date, COUNT(t.*)::int AS value
        FROM generate_series(date_trunc('day', ${since}), date_trunc('day', now()), interval '1 day') d
        LEFT JOIN ${table} t ON date_trunc('day', t."${column}") = d AND ${where}
       GROUP BY d ORDER BY d`;

    const [
      [u],
      signups,
      [w],
      platforms,
      [p],
      publishedPerDay,
      [v],
      perDay,
      topPages,
      referrers,
      countries,
      devices,
      [t],
    ] = await Promise.all([
      q<Record<string, unknown>>(`SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE "createdAt" > ${since}) AS new,
          COUNT(*) FILTER (WHERE "lastSignInAt" > ${since}) AS active,
          COUNT(*) FILTER (WHERE "platformRole" = 'admin') AS admins
        FROM users`),
      q<DayPoint>(series('users', 'createdAt')),
      q<Record<string, unknown>>(`SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE "createdAt" > ${since}) AS new,
          COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM social_accounts a WHERE a."workspaceId" = w.id)) AS "withAccounts"
        FROM workspaces w`),
      q<Record<string, unknown>>(
        `SELECT platform::text AS platform,
            COUNT(*) FILTER (WHERE status = 'active') AS active,
            COUNT(*) FILTER (WHERE status = 'needs_reconnect') AS "needsReconnect"
          FROM social_accounts GROUP BY platform ORDER BY COUNT(*) DESC`,
        [],
      ),
      q<Record<string, unknown>>(`SELECT
          COUNT(*) FILTER (WHERE status = 'scheduled' AND "scheduledAt" > now()) AS scheduled,
          COUNT(*) FILTER (WHERE status = 'draft') AS drafts,
          COUNT(*) FILTER (WHERE status = 'published' AND "publishedAt" > ${since}) AS published,
          COUNT(*) FILTER (WHERE status = 'failed' AND "updatedAt" > ${since}) AS failed
        FROM post_targets`),
      q<DayPoint>(
        series('post_targets', 'publishedAt', `t.status = 'published'`),
      ),
      q<Record<string, unknown>>(`SELECT COUNT(*) AS views,
          COUNT(DISTINCT ("visitorHash", date_trunc('day', "createdAt"))) AS visitors
        FROM page_views WHERE "createdAt" > ${since}`),
      q<{ date: string; views: number; visitors: number }>(`
        SELECT to_char(d, 'YYYY-MM-DD') AS date, COUNT(v.*)::int AS views,
               COUNT(DISTINCT v."visitorHash")::int AS visitors
          FROM generate_series(date_trunc('day', ${since}), date_trunc('day', now()), interval '1 day') d
          LEFT JOIN page_views v ON date_trunc('day', v."createdAt") = d
         GROUP BY d ORDER BY d`),
      q<{
        path: string;
        views: number;
      }>(`SELECT path, COUNT(*)::int AS views FROM page_views
         WHERE "createdAt" > ${since} GROUP BY path ORDER BY views DESC LIMIT 10`),
      q<{
        host: string;
        views: number;
      }>(`SELECT "referrerHost" AS host, COUNT(*)::int AS views FROM page_views
         WHERE "createdAt" > ${since} AND "referrerHost" IS NOT NULL
         GROUP BY host ORDER BY views DESC LIMIT 6`),
      q<{
        country: string;
        views: number;
      }>(`SELECT country, COUNT(*)::int AS views FROM page_views
         WHERE "createdAt" > ${since} AND country IS NOT NULL
         GROUP BY country ORDER BY views DESC LIMIT 6`),
      q<{
        device: string;
        views: number;
      }>(`SELECT COALESCE(device, 'desktop') AS device, COUNT(*)::int AS views FROM page_views
         WHERE "createdAt" > ${since} GROUP BY 1 ORDER BY views DESC`),
      q<Record<string, unknown>>(
        `SELECT COUNT(*) FILTER (WHERE status = 'open') AS open,
            COUNT(*) FILTER (WHERE status = 'pending') AS pending,
            COUNT(*) AS total FROM support_tickets`,
        [],
      ),
    ]);

    const byPlatform = platforms.map((r) => ({
      platform: String(r.platform),
      active: int(r.active),
      needsReconnect: int(r.needsReconnect),
    }));
    return {
      days,
      users: {
        total: int(u.total),
        new: int(u.new),
        active: int(u.active),
        admins: int(u.admins),
        signups,
      },
      workspaces: {
        total: int(w.total),
        new: int(w.new),
        withAccounts: int(w.withAccounts),
      },
      accounts: {
        total: byPlatform.reduce((n, r) => n + r.active + r.needsReconnect, 0),
        needsReconnect: byPlatform.reduce((n, r) => n + r.needsReconnect, 0),
        byPlatform,
      },
      posts: {
        scheduled: int(p.scheduled),
        drafts: int(p.drafts),
        published: int(p.published),
        failed: int(p.failed),
        publishedPerDay,
      },
      visits: {
        views: int(v.views),
        visitors: int(v.visitors),
        perDay,
        topPages,
        referrers,
        countries,
        devices,
      },
      tickets: {
        open: int(t.open),
        pending: int(t.pending),
        total: int(t.total),
      },
      subscriptions: { available: false },
    };
  }

  async listUsers(query: {
    search?: string;
    limit: number;
    offset: number;
  }): Promise<{ total: number; items: AdminUserRow[] }> {
    const search = query.search?.trim().toLowerCase();
    const where = search
      ? `WHERE lower(u.email) LIKE $3 OR lower(u.name) LIKE $3`
      : '';
    const params: unknown[] = [query.limit, query.offset];
    if (search) params.push(`%${search.replace(/[%_\\]/g, '\\$&')}%`);
    const rows: (Omit<AdminUserRow, 'platformRole'> & {
      platformRole: User['platformRole'];
    })[] = await this.db.query(
      `SELECT u.id, u.email, u.name, u."platformRole", u."createdAt", u."lastSignInAt",
                (SELECT COUNT(*)::int FROM workspace_members m WHERE m."userId" = u.id) AS workspaces
           FROM users u ${where}
          ORDER BY u."createdAt" DESC LIMIT $1 OFFSET $2`,
      params,
    );
    const [{ total }]: { total: number }[] = await this.db.query(
      `SELECT COUNT(*)::int AS total FROM users u ${where.replace(/\$3/g, '$1')}`,
      search ? [params[2]] : [],
    );
    return {
      total,
      items: rows.map((r) => ({
        ...r,
        platformRole: this.users.roleOf(r),
        createdAt: new Date(r.createdAt).toISOString(),
        lastSignInAt: r.lastSignInAt
          ? new Date(r.lastSignInAt).toISOString()
          : null,
      })),
    };
  }

  /** Super admin only (enforced by the controller). The super admin can't be changed. */
  async setRole(
    userId: string,
    role: PlatformRole.User | PlatformRole.Admin,
  ): Promise<AdminUserRow> {
    const user = await this.usersRepo.findOneBy({ id: userId });
    if (!user) throw new NotFoundException('We couldn’t find that person.');
    if (this.users.roleOf(user) === PlatformRole.SuperAdmin) {
      throw new BadRequestException(
        'The super admin’s role can’t be changed here. It comes from SUPER_ADMIN_EMAIL.',
      );
    }
    await this.usersRepo.update(user.id, { platformRole: role });
    const { items } = await this.listUsers({
      search: user.email,
      limit: 1,
      offset: 0,
    });
    return items[0];
  }

  async listWorkspaces(query: {
    search?: string;
    limit: number;
    offset: number;
  }): Promise<{ total: number; items: AdminWorkspaceRow[] }> {
    const search = query.search?.trim().toLowerCase();
    const where = search ? `WHERE lower(w.name) LIKE $3` : '';
    const params: unknown[] = [query.limit, query.offset];
    if (search) params.push(`%${search.replace(/[%_\\]/g, '\\$&')}%`);
    const items: AdminWorkspaceRow[] = await this.db.query(
      `SELECT w.id, w.name, w."createdAt",
              (SELECT u.email FROM workspace_members m JOIN users u ON u.id = m."userId"
                WHERE m."workspaceId" = w.id AND m.role = 'owner' LIMIT 1) AS owner,
              (SELECT COUNT(*)::int FROM workspace_members m WHERE m."workspaceId" = w.id) AS members,
              (SELECT COUNT(*)::int FROM social_accounts a WHERE a."workspaceId" = w.id) AS accounts,
              (SELECT COUNT(*)::int FROM post_targets t JOIN social_accounts a ON a.id = t."accountId"
                WHERE a."workspaceId" = w.id AND t.status = 'scheduled' AND t."scheduledAt" > now()) AS scheduled,
              (SELECT COUNT(*)::int FROM post_targets t JOIN social_accounts a ON a.id = t."accountId"
                WHERE a."workspaceId" = w.id AND t.status = 'published') AS published
         FROM workspaces w ${where}
        ORDER BY w."createdAt" DESC LIMIT $1 OFFSET $2`,
      params,
    );
    const [{ total }]: { total: number }[] = await this.db.query(
      `SELECT COUNT(*)::int AS total FROM workspaces w ${where.replace(/\$3/g, '$1')}`,
      search ? [params[2]] : [],
    );
    return {
      total,
      items: items.map((r) => ({
        ...r,
        createdAt: new Date(r.createdAt).toISOString(),
      })),
    };
  }
}
