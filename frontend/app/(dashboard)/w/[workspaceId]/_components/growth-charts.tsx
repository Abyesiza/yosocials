"use client";

import { useMemo } from "react";
import { LuChartLine, LuUsers } from "react-icons/lu";
import { LineChart, type Series } from "@/app/components/charts/line-chart";
import { Card, CardHeader } from "@/app/components/ui";
import { Bone } from "@/app/components/skeletons";
import { useApi } from "@/app/lib/api/client";
import type { TrendPoint } from "@/app/lib/api/types";
import { useAudience } from "./audience";
import { useWorkspace } from "./workspace-context";

/** Engagement per day and followers per account, side by side: two measures, two charts, never two axes. */
export function GrowthCharts({ days }: { days: number }) {
  const { base } = useWorkspace();
  const { data: trend } = useApi<TrendPoint[]>(`${base}/analytics/trend?days=${days}`, { revalidateOnFocus: false });
  const { data: audience } = useAudience(days);

  const followers = useMemo(() => {
    if (!audience) return null;
    const tracked = audience.accounts.filter((a) => a.series.length > 0);
    const dates = [...new Set(tracked.flatMap((a) => a.series.map((p) => p.date)))].sort();
    // Slots follow the account's place in the workspace list, so filtering never repaints the others.
    const slotOf = new Map(audience.accounts.map((a, i) => [a.accountId, i + 1]));
    // Indexed to each account's first reading: a 50K and a 3K account share one scale without the small one flattening.
    const series: Series[] = tracked.map((a) => {
      const byDate = new Map(a.series.map((p) => [p.date, p.followers]));
      const start = a.series.find((p) => p.followers !== null)?.followers ?? 0;
      return {
        key: a.accountId,
        label: a.displayName,
        slot: slotOf.get(a.accountId),
        values: dates.map((d) => {
          const v = byDate.get(d);
          return v === null || v === undefined ? null : v - start;
        }),
      };
    });
    return { dates, series };
  }, [audience]);

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader title="Engagement over time" description="Likes, reposts and replies on posts published each day" icon={<LuChartLine />} />
        <div className="p-5">
          {!trend ? <Bone className="h-[220px] w-full" /> : trend.every((d) => d.engagement === 0) ? (
            <p className="py-16 text-center text-sm text-muted-foreground">No engagement in this period yet. Publish a post to see it here.</p>
          ) : (
            <LineChart area label={`Engagement per day, last ${days} days`} dates={trend.map((d) => d.date)} series={[{ key: "engagement", label: "Engagement", values: trend.map((d) => d.engagement) }]} />
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="Follower growth" description="Followers gained per account since the start of the period" icon={<LuUsers />} />
        <div className="p-5">
          {!followers ? <Bone className="h-[220px] w-full" /> : followers.series.length === 0 || followers.dates.length < 2 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">Follower growth appears after a couple of days of readings.</p>
          ) : (
            <LineChart label={`Followers gained per account, last ${days} days`} dates={followers.dates} series={followers.series} format={(n) => `${n > 0 ? "+" : ""}${new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n)}`} />
          )}
        </div>
      </Card>
    </div>
  );
}
