"use client";

import { useState } from "react";
import useSWRInfinite from "swr/infinite";
import { LuCalendarDays, LuHeart, LuSend, LuSparkles, LuTrendingUp, LuUsers } from "react-icons/lu";
import { Button, ButtonLink, EmptyState, ErrorNote, PageHeader, StatCard } from "@/app/components/ui";
import { Bone } from "@/app/components/skeletons";
import { FeedSkeleton } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { Account, FeedItem, Me, Overview, Paginated } from "@/app/lib/api/types";
import { compact } from "@/app/lib/format";
import { AccountStories } from "./account-stories";
import { Delta, useAudience } from "./audience";
import { FeedRail } from "./feed-rail";
import { PostCard } from "./post-card";
import { useWorkspace } from "./workspace-context";

const PAGE = 12;

export function FeedView() {
  const { base, href, can, workspace } = useWorkspace();
  const { data: me } = useApi<Me>("/me");
  const { data: accounts } = useApi<Account[]>(`${base}/accounts`);
  const [accountId, setAccountId] = useState<string | null>(null);

  const feed = useSWRInfinite<Paginated<FeedItem>>(
    (index, previous) => {
      if (previous && previous.offset + previous.items.length >= previous.total) return null;
      const q = new URLSearchParams({ limit: String(PAGE), offset: String(index * PAGE) });
      if (accountId) q.set("accountId", accountId);
      return `${base}/feed?${q}`;
    },
    (path: string) => api<Paginated<FeedItem>>(path),
  );
  const items = feed.data?.flatMap((p) => p.items) ?? [];
  const total = feed.data?.[0]?.total ?? 0;

  const firstName = me?.user.name?.split(" ")[0];
  return (
    <div>
      <PageHeader
        eyebrow={workspace?.name}
        // `me` loads in the browser, so the clock-based greeting never mismatches the server render.
        title={me ? `${greeting()}${firstName ? `, ${firstName}` : ""}` : "Home"}
        subtitle="Here’s how your accounts are doing, and what goes out next."
        actions={can("editor") && (
          <>
            <ButtonLink href={href("/plan")} variant="outline"><LuSparkles className="h-4 w-4" aria-hidden /> Plan with AI</ButtonLink>
            <ButtonLink href={href("/calendar")} variant="outline" className="hidden sm:inline-flex"><LuCalendarDays className="h-4 w-4" aria-hidden /> Calendar</ButtonLink>
          </>
        )}
      />
      <WeekStats />
      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[minmax(0,1fr)_23rem]">
      <section aria-labelledby="published-heading" className="min-w-0">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 id="published-heading" className="text-lg font-semibold tracking-tight text-foreground">Published</h2>
            <p className="text-sm text-muted-foreground">Everything you’ve posted, across every account.</p>
          </div>
        </div>
        <AccountStories accounts={accounts} selected={accountId} onSelect={setAccountId} />
        <ErrorNote error={feed.error} />
        {!feed.data && !feed.error && <FeedSkeleton />}
        {feed.data && items.length === 0 && <EmptyFeed hasAccounts={Boolean(accounts?.length)} canCreate={can("editor")} canConnect={can("admin")} href={href} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
          {items.map((item) => (
            <PostCard key={item.id} item={item} />
          ))}
        </div>
        {items.length < total && (
          <div className="flex justify-center py-8">
            <Button variant="outline" loading={feed.isValidating} onClick={() => feed.setSize(feed.size + 1)}>
              Load more
            </Button>
          </div>
        )}
      </section>
      <FeedRail />
      </div>
    </div>
  );
}

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** The week at a glance, above everything else. */
function WeekStats() {
  const { base, href } = useWorkspace();
  const { data } = useApi<Overview>(`${base}/analytics/overview?days=7`);
  const { data: audience } = useAudience(7);
  const value = (n: number | undefined) => (data ? compact(n) : <Bone className="h-7 w-16" />);
  const note = <a href={href("/analytics")} className="font-medium text-primary hover:underline">Last 7 days</a>;
  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <StatCard label="Posts published" value={value(data?.totals.posts)} icon={<LuSend />} note={note} />
      <StatCard label="Engagement" value={value(data?.totals.engagement)} icon={<LuTrendingUp />} note="Likes, reposts and replies" />
      <StatCard label="Likes" value={value(data?.totals.likes)} icon={<LuHeart />} note="Across every account" />
      <StatCard label="Followers" value={audience ? compact(audience.totals.followers) : <Bone className="h-7 w-16" />} icon={<LuUsers />} note={<Delta value={audience?.accounts.some((a) => a.change) ? audience.totals.followersChange : null} period="in 7 days" />} />
    </div>
  );
}

function EmptyFeed({ hasAccounts, canCreate, canConnect, href }: { hasAccounts: boolean; canCreate: boolean; canConnect: boolean; href: (p?: string) => string }) {
  if (hasAccounts) {
    return (
      <EmptyState
        title="Nothing published yet"
        body="Posts you publish from Aby Socials show up here with their likes, reposts and replies."
        action={canCreate && <ButtonLink href={href("/create")}>Create post</ButtonLink>}
      />
    );
  }
  return (
    <EmptyState
      title="Connect your first account"
      body="Connect Instagram, LinkedIn, X, TikTok, Bluesky, Mastodon, Telegram or Discord to post to all of them from one place."
      action={canConnect && <ButtonLink href={href("/accounts")}>Connect an account</ButtonLink>}
    />
  );
}
