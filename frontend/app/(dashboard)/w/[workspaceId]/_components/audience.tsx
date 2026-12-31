"use client";

import { LuArrowDownRight, LuArrowUpRight, LuUsers } from "react-icons/lu";
import { Avatar, Card, CardHeader, cn, PlatformIcon, platformLabel, StatCard } from "@/app/components/ui";
import { Bone } from "@/app/components/skeletons";
import { useApi } from "@/app/lib/api/client";
import type { AudienceAccount, AudienceReport } from "@/app/lib/api/types";
import { compact, timeAgo } from "@/app/lib/format";
import { useWorkspace } from "./workspace-context";

export function useAudience(days: number) {
  const { base } = useWorkspace();
  return useApi<AudienceReport>(`${base}/analytics/audience?days=${days}`, { revalidateOnFocus: false });
}

/** Signed change with an arrow, so direction never relies on colour alone. */
export function Delta({ value, period }: { value: number | null | undefined; period?: string }) {
  if (value === null || value === undefined) return <span className="text-xs text-muted-foreground">No change yet</span>;
  const up = value > 0;
  const Icon = up ? LuArrowUpRight : LuArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium tabular-nums", value === 0 ? "text-muted-foreground" : up ? "text-success" : "text-destructive")}>
      {value !== 0 && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {value > 0 ? "+" : value < 0 ? "−" : ""}
      {compact(Math.abs(value))}
      {period && <span className="ml-1 font-normal text-muted-foreground">{period}</span>}
    </span>
  );
}

/** Followers per day: de-emphasised line, latest day in the accent, a hover title per day. */
function Sparkline({ series, label }: { series: AudienceAccount["series"]; label: string }) {
  const points = series.filter((p): p is { date: string; followers: number } => p.followers !== null);
  if (points.length < 2) return null;
  const W = 120;
  const H = 36;
  const values = points.map((p) => p.followers);
  const min = Math.min(...values);
  const span = Math.max(1, Math.max(...values) - min);
  const xy = points.map((p, i) => [(i / (points.length - 1)) * (W - 8) + 4, H - 4 - ((p.followers - min) / span) * (H - 8)] as const);
  const [lx, ly] = xy[xy.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-9 w-[120px] shrink-0 overflow-visible" role="img" aria-label={`${label}: ${compact(values[0])} to ${compact(values.at(-1))} followers`}>
      <polyline points={xy.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" className="stroke-muted-foreground/45" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r={4} className="fill-primary stroke-card" strokeWidth={2} />
      {xy.map(([x], i) => (
        <rect key={points[i].date} x={x - W / points.length / 2} y={0} width={W / points.length} height={H} fill="transparent">
          <title>{`${points[i].date}: ${points[i].followers.toLocaleString("en-GB")} followers`}</title>
        </rect>
      ))}
    </svg>
  );
}

function AccountTile({ a, days }: { a: AudienceAccount; days: number }) {
  const l = a.latest;
  const extra = [
    l?.following !== null && l?.following !== undefined && `${compact(l.following)} following`,
    l?.posts !== null && l?.posts !== undefined && `${compact(l.posts)} ${a.platform === "tiktok" ? "videos" : "posts"}`,
    l?.likes !== null && l?.likes !== undefined && `${compact(l.likes)} likes`,
  ].filter(Boolean);
  return (
    <li className="rounded-2xl border border-border bg-card p-3.5 shadow-card">
      <div className="flex items-center gap-3">
        <span className="relative">
          <Avatar name={a.displayName} src={a.avatarUrl} size={32} />
          <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-card p-0.5"><PlatformIcon platform={a.platform} size={11} /></span>
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{a.displayName}</p>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">{compact(l?.followers)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{a.platform === "telegram" ? "subscribers" : "followers"}</p>
        </div>
        <Sparkline series={a.series} label={a.displayName} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <Delta value={a.change?.followers} period={`in ${days} days`} />
        {l && <span className="text-xs text-muted-foreground">Updated {timeAgo(l.capturedAt)}</span>}
      </div>
      {extra.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{extra.join(" · ")}</p>}
    </li>
  );
}

/** Followers and growth for every account, read by Inngest a few times a day. */
export function AudienceSection({ days }: { days: number }) {
  const { data } = useAudience(days);
  if (!data) return <Bone className="h-40 w-full rounded-2xl" />;
  const tracked = data.accounts.filter((a) => a.latest);
  const waiting = data.accounts.filter((a) => a.supported && !a.latest);
  const unsupported = data.accounts.filter((a) => !a.supported);
  if (data.accounts.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Audience" description="Followers across your accounts, checked every 6 hours" icon={<LuUsers />} />
      <div className="space-y-5 p-5">
        {tracked.length === 0 && (
          <p className="text-sm text-muted-foreground">
            We read follower counts every 6 hours. Your first numbers appear after the next check, or press Refresh now.
          </p>
        )}
        {tracked.length > 0 && (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            <li className="flex">
              <StatCard className="flex-1 bg-gradient-to-br from-accent to-card" label="Total followers" value={compact(data.totals.followers)} icon={<LuUsers />} note={<Delta value={tracked.some((a) => a.change) ? data.totals.followersChange : null} period={`in ${days} days`} />} />
            </li>
            {tracked.map((a) => <AccountTile key={a.accountId} a={a} days={days} />)}
          </ul>
        )}
        {(waiting.length > 0 || unsupported.length > 0) && (
          <p className="text-xs text-muted-foreground">
            {waiting.length > 0 && `Waiting for the first check: ${waiting.map((a) => a.displayName).join(", ")}. `}
            {unsupported.length > 0 && <Unsupported names={[...new Set(unsupported.map((a) => platformLabel(a.platform)))]} />}
          </p>
        )}
      </div>
    </Card>
  );
}

function Unsupported({ names }: { names: string[] }) {
  return <>{names.join(" and ")} {names.length === 1 ? "doesn’t" : "don’t"} share follower counts with apps.</>;
}

/** Followers, growth and post count on an account card, from the latest reading. */
export function AccountAudience({ accountId }: { accountId: string }) {
  const { data } = useAudience(30);
  const a = data?.accounts.find((x) => x.accountId === accountId);
  if (!a?.supported) return null;
  if (!a.latest) return <p className="mt-3 rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Followers appear here after the first check.</p>;
  const items: [string, number | null][] = [
    [a.platform === "telegram" ? "Subscribers" : "Followers", a.latest.followers],
    [a.platform === "tiktok" ? "Videos" : "Posts", a.latest.posts],
    a.latest.likes !== null ? ["Likes", a.latest.likes] : ["Following", a.latest.following],
  ];
  const shown = items.filter(([, v]) => v !== null);
  return (
    <div className="mt-3 rounded-xl bg-muted/50 px-3 py-2">
      <dl className="grid gap-2 text-center" style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}>
        {shown.map(([label, value]) => (
          <div key={label}>
            <dd className="text-sm font-bold tabular-nums text-foreground">{compact(value)}</dd>
            <dt className="text-xs text-muted-foreground">{label}</dt>
          </div>
        ))}
      </dl>
      {a.change?.followers !== null && a.change?.followers !== undefined && (
        <p className="mt-2 text-center"><Delta value={a.change.followers} period="in 30 days" /></p>
      )}
    </div>
  );
}
