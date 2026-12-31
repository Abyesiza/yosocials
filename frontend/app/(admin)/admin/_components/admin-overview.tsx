"use client";

import { useState } from "react";
import { LuCalendarClock, LuCreditCard, LuEye, LuGlobe, LuLifeBuoy, LuLink2, LuMonitorSmartphone, LuSend, LuUserPlus, LuUsers } from "react-icons/lu";
import { LineChart } from "@/app/components/charts/line-chart";
import { Card, CardHeader, Chip, ErrorNote, PageHeader, PlatformIcon, platformLabel, StatCard } from "@/app/components/ui";
import { Bone } from "@/app/components/skeletons";
import { useApi } from "@/app/lib/api/client";
import type { AdminOverview } from "@/app/lib/api/types";
import { compact } from "@/app/lib/format";

const RANGES = [7, 30, 90] as const;

const regionName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en-GB"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** Ranked rows: a name, a bar and a figure, bars aligned. */
function MeterList({ rows, empty }: { rows: { key: string; label: React.ReactNode; value: number }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="px-5 py-6 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3.5rem] items-center gap-3 px-5 py-2.5 text-sm">
          <span className="truncate text-foreground">{r.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-2 rounded-full bg-primary" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="text-right font-semibold tabular-nums text-foreground">{compact(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function AdminOverviewView() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const { data, error } = useApi<AdminOverview>(`/admin/overview?days=${days}`, { revalidateOnFocus: false });
  const v = (n: number | undefined) => (data ? compact(n) : <Bone className="h-7 w-14" />);

  return (
    <div>
      <PageHeader eyebrow="Admin" title="Platform overview" subtitle="Everyone using Aby Socials: people, visits, posts, connected accounts and support." />
      <div role="group" aria-label="Time range" className="mb-5 flex gap-2">
        {RANGES.map((r) => <Chip key={r} active={days === r} onClick={() => setDays(r)}>{r} days</Chip>)}
      </div>
      <ErrorNote error={error} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="People" value={v(data?.users.total)} icon={<LuUsers />} note={data && `${compact(data.users.new)} new · ${compact(data.users.active)} active`} />
        <StatCard label="Visitors" value={v(data?.visits.visitors)} icon={<LuEye />} note={data && `${compact(data.visits.views)} page views`} />
        <StatCard label="Scheduled posts" value={v(data?.posts.scheduled)} icon={<LuCalendarClock />} note={data && `${compact(data.posts.drafts)} drafts waiting`} />
        <StatCard label="Published" value={v(data?.posts.published)} icon={<LuSend />} note={data && `${compact(data.posts.failed)} failed in ${days} days`} />
        <StatCard label="Connected accounts" value={v(data?.accounts.total)} icon={<LuLink2 />} note={data && `${compact(data.accounts.needsReconnect)} need reconnecting`} />
        <StatCard label="Open tickets" value={v(data?.tickets.open)} icon={<LuLifeBuoy />} note={data && `${compact(data.tickets.pending)} waiting on people`} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Visits" description="Page views and unique visitors per day, without cookies" icon={<LuEye />} />
          <div className="p-5">
            {data ? (
              <LineChart label={`Visits per day, last ${days} days`} dates={data.visits.perDay.map((d) => d.date)} series={[
                { key: "views", label: "Page views", values: data.visits.perDay.map((d) => d.views), slot: 1 },
                { key: "visitors", label: "Visitors", values: data.visits.perDay.map((d) => d.visitors), slot: 3 },
              ]} />
            ) : <Bone className="h-[220px] w-full" />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Subscriptions" icon={<LuCreditCard />} />
          <div className="space-y-2 p-5 text-sm">
            <p className="font-medium text-foreground">Billing isn’t set up yet.</p>
            <p className="text-muted-foreground">Everyone is on the free plan. Plans, payments and subscriber numbers appear here once billing is added.</p>
            {data && <p className="pt-2 text-muted-foreground"><span className="font-semibold tabular-nums text-foreground">{compact(data.workspaces.total)}</span> {data.workspaces.total === 1 ? "workspace" : "workspaces"}, {compact(data.workspaces.withAccounts)} with a connected account, {compact(data.workspaces.new)} new in {days} days.</p>}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Sign-ups" description="New people per day" icon={<LuUserPlus />} />
          <div className="p-5">{data ? <LineChart area label="Sign-ups per day" dates={data.users.signups.map((d) => d.date)} series={[{ key: "signups", label: "Sign-ups", values: data.users.signups.map((d) => d.value) }]} height={180} /> : <Bone className="h-[180px] w-full" />}</div>
        </Card>
        <Card>
          <CardHeader title="Posts published" description="Across every workspace, per day" icon={<LuSend />} />
          <div className="p-5">{data ? <LineChart area label="Posts published per day" dates={data.posts.publishedPerDay.map((d) => d.date)} series={[{ key: "published", label: "Published", values: data.posts.publishedPerDay.map((d) => d.value) }]} height={180} /> : <Bone className="h-[180px] w-full" />}</div>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 2xl:grid-cols-4">
        <Card>
          <CardHeader title="Accounts by platform" icon={<LuLink2 />} />
          <MeterList empty="No accounts connected yet." rows={(data?.accounts.byPlatform ?? []).map((p) => ({ key: p.platform, value: p.active + p.needsReconnect, label: <span className="flex items-center gap-2"><PlatformIcon platform={p.platform} size={14} />{platformLabel(p.platform)}{p.needsReconnect > 0 && <span className="text-xs text-warning">{p.needsReconnect} to reconnect</span>}</span> }))} />
        </Card>
        <Card>
          <CardHeader title="Top pages" icon={<LuEye />} />
          <MeterList empty="No visits in this period yet." rows={(data?.visits.topPages ?? []).map((p) => ({ key: p.path, value: p.views, label: <code className="font-mono text-xs">{p.path}</code> }))} />
        </Card>
        <Card>
          <CardHeader title="Where visitors come from" icon={<LuGlobe />} />
          <MeterList empty="No referrers yet." rows={(data?.visits.referrers ?? []).map((r) => ({ key: r.host, value: r.views, label: r.host }))} />
          <div className="border-t border-border" />
          <MeterList empty="No countries yet." rows={(data?.visits.countries ?? []).map((c) => ({ key: c.country, value: c.views, label: regionName(c.country) }))} />
        </Card>
        <Card>
          <CardHeader title="Devices" icon={<LuMonitorSmartphone />} />
          <MeterList empty="No visits yet." rows={(data?.visits.devices ?? []).map((d) => ({ key: d.device, value: d.views, label: d.device[0].toUpperCase() + d.device.slice(1) }))} />
        </Card>
      </div>
    </div>
  );
}
