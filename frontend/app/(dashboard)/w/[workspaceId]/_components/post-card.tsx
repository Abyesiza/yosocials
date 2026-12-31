"use client";

import Link from "next/link";
import type { IconType } from "react-icons";
import { LuCalendarCheck, LuExternalLink, LuEye, LuHeart, LuMessageCircle, LuQuote, LuRepeat2, LuSparkles } from "react-icons/lu";
import { Avatar, Card, cn, focusRing, PlatformIcon, platformLabel, StatusBadge } from "@/app/components/ui";
import type { FeedItem } from "@/app/lib/api/types";
import { compact, dateTime, timeAgo } from "@/app/lib/format";
import { MediaGallery, useTakesMedia } from "./media-gallery";
import { useWorkspace } from "./workspace-context";

/** One published (or failed) post: who, when (and when it was scheduled), what, and how it did. */
export function PostCard({ item }: { item: FeedItem }) {
  const { href } = useWorkspace();
  const { account, metrics } = item;
  const takesMedia = useTakesMedia(account.platform);
  const published = item.status === "published";
  const engagement = [metrics.likes, metrics.reposts, metrics.replies, metrics.quotes].reduce<number>((n, v) => n + (v ?? 0), 0);

  return (
    <Card className="flex flex-col overflow-hidden transition-shadow hover:shadow-elevated">
      <header className="flex items-center gap-3 px-4 pt-4">
        <span className="relative">
          <Avatar name={account.displayName} src={account.avatarUrl} size={36} />
          <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-card p-0.5">
            <PlatformIcon platform={account.platform} size={12} />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{account.displayName}</p>
          <p className="truncate text-xs text-muted-foreground">{account.handle}</p>
        </div>
        {!published && <StatusBadge status={item.status} />}
      </header>

      <Link href={href(`/posts/${item.postId}`)} className={cn("mx-4 mt-3 block flex-1 rounded-md", focusRing)}>
        {item.postTitle && <h3 className="mb-1 line-clamp-1 text-[15px] font-semibold tracking-tight text-foreground">{item.postTitle}</h3>}
        <p className={cn("whitespace-pre-wrap break-words text-sm leading-6 text-foreground/90", item.postTitle ? "line-clamp-3" : "line-clamp-4")}>{item.text}</p>
      </Link>
      {takesMedia && item.media.length > 0 && <MediaGallery files={item.media} platform={account.platform} className="mx-4 mt-3" />}

      <p className="mx-4 mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {item.scheduledAt && (
          <span className="inline-flex items-center gap-1" title={`Scheduled for ${dateTime(item.scheduledAt)}`}>
            <LuCalendarCheck className="h-3.5 w-3.5" aria-hidden /> Scheduled {dateTime(item.scheduledAt)}
          </span>
        )}
        {item.scheduledAt && item.publishedAt && <span aria-hidden>·</span>}
        {item.publishedAt && <span>Published {timeAgo(item.publishedAt)}</span>}
        {item.scheduleReason && !item.publishedAt && (
          <span className="inline-flex items-center gap-1"><LuSparkles className="h-3.5 w-3.5" aria-hidden /> Time picked by AI</span>
        )}
      </p>

      {published ? (
        <footer className="@container mt-3 flex items-center gap-3 border-t border-border bg-muted/30 px-4 py-2.5 text-sm text-foreground @[20rem]:gap-4">
          <Metric Icon={LuEye} value={metrics.views} label="views" />
          <Metric Icon={LuHeart} value={metrics.likes} label="likes" />
          <Metric Icon={LuRepeat2} value={metrics.reposts} label="reposts" />
          <Metric Icon={LuMessageCircle} value={metrics.replies} label="replies" />
          <Metric Icon={LuQuote} value={metrics.quotes} label="quotes" />
          <span className="ml-auto flex items-center gap-1">
            {engagement > 0 && <span className="hidden whitespace-nowrap text-xs text-muted-foreground @[22rem]:inline" title="Likes, reposts, replies and quotes">{compact(engagement)} total</span>}
            {item.externalUrl && (
              <a
                href={item.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`View on ${platformLabel(account.platform)}`}
                className={cn("flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground sm:h-8 sm:w-8", focusRing)}
              >
                <LuExternalLink className="h-4 w-4" />
              </a>
            )}
          </span>
        </footer>
      ) : (
        item.lastError && <p className="mx-4 mb-4 mt-2 line-clamp-2 text-xs text-destructive">{item.lastError}</p>
      )}
      {!published && !item.lastError && <div className="pb-4" />}
    </Card>
  );
}

// Platforms that don't report a number get no icon rather than a fake 0.
function Metric({ Icon, value, label }: { Icon: IconType; value: number | null; label: string }) {
  if (value === null) return null;
  return (
    <span className="flex items-center gap-1" title={`${value.toLocaleString("en-GB")} ${label}`}>
      <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
      <span className="font-semibold tabular-nums">{compact(value)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
