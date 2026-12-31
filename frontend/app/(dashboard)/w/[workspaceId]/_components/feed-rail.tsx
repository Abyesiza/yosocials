"use client";

import Link from "next/link";
import { useMemo } from "react";
import { LuCalendarClock, LuClipboardCheck, LuTriangleAlert } from "react-icons/lu";
import { Avatar, Card, CardHeader, cn, focusRing, PlatformIcon, StickyColumn } from "@/app/components/ui";
import { Bone } from "@/app/components/skeletons";
import { useApi } from "@/app/lib/api/client";
import type { FeedItem, Paginated, Post } from "@/app/lib/api/types";
import { dateTime } from "@/app/lib/format";
import { useWorkspace } from "./workspace-context";

export function FeedRail() {
  return (
    // Beside the feed on wide screens, above it on tablets, after it on phones.
    <StickyColumn label="What needs you" className="grid grid-cols-1 content-start items-start gap-4 md:order-first md:grid-cols-2 xl:order-none xl:grid-cols-1">
      <NeedsAttention />
      <AwaitingApproval />
      <UpNext />
    </StickyColumn>
  );
}

/** Drafts (autopilot's included) that only go out once someone approves them. Hidden when there are none. */
function AwaitingApproval() {
  const { base, href, can } = useWorkspace();
  const { data } = useApi<Paginated<Post>>(`${base}/posts?status=draft&limit=4`);
  if (!data || data.total === 0) return null;
  return (
    <Card>
      <CardHeader title="Waiting for approval" description="Drafts don’t go out until you approve them" icon={<LuClipboardCheck />} action={<span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-foreground">{data.total}</span>} />
      <ul className="divide-y divide-border">
        {data.items.map((post) => {
          const first = post.targets[0];
          return (
            <li key={post.id}>
              <Link href={href(`/posts/${post.id}`)} className={cn("flex gap-3 px-4 py-2.5 hover:bg-muted", focusRing)}>
                <span className="flex shrink-0 -space-x-1.5 self-start pt-0.5">
                  {post.targets.slice(0, 3).map((t) => <span key={t.id} className="grid place-items-center rounded-full bg-card p-0.5 ring-1 ring-border"><PlatformIcon platform={t.account.platform} size={12} /></span>)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1 text-sm font-medium text-foreground">{post.title ?? first?.text ?? post.body}</span>
                  <span className="block text-xs text-muted-foreground">{first?.scheduledAt ? `Suggested ${dateTime(first.scheduledAt)}` : "No time yet"}{post.source === "agent" && " · Planned by AI"}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {can("editor") && data.total > data.items.length && (
        <Link href={href("/calendar")} className="block border-t border-border px-4 py-2.5 text-xs font-semibold text-primary hover:underline">Review all {data.total} drafts on the calendar</Link>
      )}
    </Card>
  );
}

/** Posts that failed or missed their time, so someone can publish them now or move them. Hidden when there are none. */
function NeedsAttention() {
  const { base, href } = useWorkspace();
  const { data } = useApi<Paginated<Post>>(`${base}/posts?status=failed&limit=5`);
  const rows = (data?.items ?? []).flatMap((post) => post.targets.filter((t) => t.status === "failed").map((target) => ({ post, target })));
  if (rows.length === 0) return null;
  return (
    <Card className="border-destructive/30">
      <CardHeader title="Needs attention" icon={<LuTriangleAlert />} action={<span className="text-xs text-muted-foreground">{data!.total} {data!.total === 1 ? "post" : "posts"}</span>} />
      <ul className="divide-y divide-border">
        {rows.slice(0, 5).map(({ post, target }) => (
          <li key={target.id}>
            <Link href={href(`/posts/${post.id}`)} className={cn("flex gap-3 px-4 py-2.5 hover:bg-muted", focusRing)}>
              <Avatar name={target.account.displayName} src={target.account.avatarUrl} size={32} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <PlatformIcon platform={target.account.platform} size={12} /> {target.scheduledAt ? `Was due ${dateTime(target.scheduledAt)}` : "Not sent"}
                </span>
                <span className="line-clamp-1 text-sm text-foreground">{target.text}</span>
                {target.lastError && <span className="line-clamp-2 text-xs text-destructive">{target.lastError}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function UpNext() {
  const { base, href } = useWorkspace();
  const range = useMemo(() => {
    const from = new Date();
    return new URLSearchParams({ from: from.toISOString(), to: new Date(from.getTime() + 7 * 86_400_000).toISOString() });
  }, []);
  const { data } = useApi<FeedItem[]>(`${base}/calendar?${range}`);
  const upcoming = (data ?? []).filter((i) => i.status === "scheduled").slice(0, 6);

  return (
    <Card>
      <CardHeader title="Up next" description="The next 7 days" icon={<LuCalendarClock />} action={<Link href={href("/calendar")} className="text-xs font-semibold text-primary hover:underline">View calendar</Link>} />
      {!data && <div className="space-y-3 p-5"><Bone className="h-10 w-full" /><Bone className="h-10 w-full" /></div>}
      {data && upcoming.length === 0 && <p className="px-5 py-4 text-sm text-muted-foreground">Nothing scheduled for the next 7 days.</p>}
      <ul className="divide-y divide-border">
        {upcoming.map((i) => (
          <li key={i.id}>
            <Link href={href(`/posts/${i.postId}`)} className={cn("flex gap-3 px-4 py-2.5 hover:bg-muted", focusRing)}>
              <Avatar name={i.account.displayName} src={i.account.avatarUrl} size={32} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <PlatformIcon platform={i.account.platform} size={12} /> {dateTime(i.scheduledAt)}
                </span>
                <span className="line-clamp-2 text-sm text-foreground">{i.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
