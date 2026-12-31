"use client";

import { useEffect, useEffectEvent } from "react";
import { Avatar, Card, ErrorNote, Field, Input, PlatformIcon, Select } from "@/app/components/ui";
import { useApi } from "@/app/lib/api/client";
import type { Account, YouTubeCreatorInfo, YouTubeOptions, YouTubePrivacy } from "@/app/lib/api/types";
import { Check, Radio } from "./tiktok-controls";
import { useWorkspace } from "./workspace-context";

/** Settings being filled in: nothing is chosen until the person chooses it. */
export type YouTubeDraft = Partial<YouTubeOptions>;

/** The attached files, as YouTube sees them. */
export interface YouTubeMedia {
  count: number;
  video: boolean;
  durationSec: number | null;
  /** Vertical or square, up to 3 minutes: YouTube makes it a Short. */
  short: boolean;
}

const TITLE_MAX = 100;
const TAGS_MAX = 500;
const SHORT_MAX_SEC = 180;

// Assignable categories; the ids are the same in every region.
const CATEGORIES: [string, string][] = [
  ["22", "People & Blogs"],
  ["1", "Film & Animation"],
  ["2", "Autos & Vehicles"],
  ["10", "Music"],
  ["15", "Pets & Animals"],
  ["17", "Sports"],
  ["19", "Travel & Events"],
  ["20", "Gaming"],
  ["23", "Comedy"],
  ["24", "Entertainment"],
  ["25", "News & Politics"],
  ["26", "Howto & Style"],
  ["27", "Education"],
  ["28", "Science & Technology"],
  ["29", "Nonprofits & Activism"],
];

const PRIVACY: [YouTubePrivacy, string, string][] = [
  ["public", "Public", "Anyone can find and watch it."],
  ["unlisted", "Unlisted", "Only people with the link can watch it."],
  ["private", "Private", "Only you and people you invite can watch it."],
];

export function youtubeMedia(items: { kind: "video" | "image"; durationSec: number | null; width: number | null; height: number | null }[]): YouTubeMedia {
  const first = items[0];
  const video = first?.kind === "video";
  const short = Boolean(video && first.width && first.height && first.height >= first.width && (first.durationSec ?? Infinity) <= SHORT_MAX_SEC);
  return { count: items.length, video, durationSec: video ? first.durationSec : null, short };
}

/** The post's first line, which becomes the title when none is set. */
export const firstLine = (text: string) => text.split("\n").find((l) => l.trim())?.trim() ?? "";

const tagList = (raw: string) => raw.split(",").map((t) => t.trim()).filter(Boolean);
const tagsLength = (tags: string[]) => tags.reduce((n, t) => n + t.length + (t.includes(" ") ? 2 : 0), 0) + Math.max(0, tags.length - 1);

/** Why this video can't go to YouTube yet; empty when ready. */
export function youtubeIssues(o: YouTubeDraft | undefined, media: YouTubeMedia, text: string, info?: YouTubeCreatorInfo): string[] {
  const issues: string[] = [];
  if (!media.video) issues.push("Add a video for YouTube.");
  else if (media.count > 1) issues.push("YouTube takes one video and no photos. Remove the extra files.");
  if (info && media.durationSec && media.durationSec > info.maxDurationSec) issues.push("Videos over 15 minutes need a verified YouTube channel: youtube.com/verify.");
  if (!o?.privacy) issues.push("Choose who can watch on YouTube.");
  if (typeof o?.madeForKids !== "boolean") issues.push("Say whether the YouTube video is made for kids.");
  if (!o?.title?.trim() && !firstLine(text)) issues.push("Add a YouTube title.");
  if (o?.tags?.length && tagsLength(o.tags) > TAGS_MAX) issues.push(`Shorten the YouTube tags to ${TAGS_MAX} characters in total.`);
  return issues;
}

/** One line for a saved version: what YouTube will show. */
export function describeYouTube(o: YouTubeDraft | null | undefined): string {
  if (!o?.privacy || typeof o.madeForKids !== "boolean") return "YouTube settings not chosen yet";
  return [
    PRIVACY.find(([v]) => v === o.privacy)?.[1],
    o.madeForKids ? "Made for kids" : "Not made for kids",
    CATEGORIES.find(([id]) => id === (o.categoryId ?? "22"))?.[1],
    o.notifySubscribers === false ? "Subscribers not notified" : null,
    o.paidPromotion ? "Paid promotion" : null,
    o.alteredContent ? "Altered or synthetic content" : null,
  ].filter(Boolean).join(" · ");
}

export function useYouTubeInfo(accountId: string) {
  const { base } = useWorkspace();
  return useApi<YouTubeCreatorInfo>(`${base}/accounts/${accountId}/creator-info`, { revalidateOnFocus: false });
}

/** How a video goes out on one YouTube channel: title, who can watch, audience and disclosures. */
export function YouTubeSettings({ account, value, onChange, media, text, onInfo }: {
  account: Pick<Account, "id" | "displayName" | "avatarUrl" | "handle">;
  value: YouTubeDraft | undefined;
  onChange: (options: YouTubeDraft) => void;
  media: YouTubeMedia;
  /** The post text for this channel: its first line is the fallback title. */
  text: string;
  /** Reports the channel's limits, so the composer can stop a video YouTube would refuse. */
  onInfo?: (info: YouTubeCreatorInfo | undefined) => void;
}) {
  const { data: info, error } = useYouTubeInfo(account.id);
  const report = useEffectEvent((i: YouTubeCreatorInfo | undefined) => onInfo?.(i));
  useEffect(() => report(info), [info]);
  const set = (patch: YouTubeDraft) => onChange({ ...value, ...patch });
  const fallback = firstLine(text);
  const tags = value?.tags ?? [];
  const tooLong = Boolean(info && media.durationSec && media.durationSec > info.maxDurationSec);

  return (
    <Card className="space-y-5 p-4">
      <div className="flex items-center gap-3">
        <Avatar name={info?.channelTitle ?? account.displayName} src={account.avatarUrl} size={36} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-foreground">
            <PlatformIcon platform="youtube" size={14} /> Posting to {info?.channelTitle ?? account.displayName}
          </p>
          <p className="truncate text-xs text-muted-foreground">{account.handle}</p>
        </div>
      </div>
      <ErrorNote error={error} />
      {media.short && <p className="rounded-xl bg-accent p-3 text-xs text-accent-foreground">This will be a YouTube Short: it’s vertical or square and up to 3 minutes.</p>}
      {tooLong && (
        <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
          This video is longer than 15 minutes. Verify the channel at youtube.com/verify to upload it, then check again.
        </p>
      )}

      <Field label="Title" hint={value?.title ? `${[...value.title].length} / ${TITLE_MAX}` : fallback ? `Leave empty to use the first line: “${fallback.slice(0, 60)}${fallback.length > 60 ? "…" : ""}”` : `Up to ${TITLE_MAX} characters.`}>
        <Input value={value?.title ?? ""} maxLength={TITLE_MAX} placeholder={fallback || "What’s the video about?"} onChange={(e) => set({ title: e.target.value.replace(/[<>]/g, "") || undefined })} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-foreground">Who can watch</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {PRIVACY.map(([v, label, hint]) => (
            <Radio key={v} name={`yt-privacy-${account.id}`} checked={value?.privacy === v} onChange={() => set({ privacy: v })} label={label} hint={hint} />
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-foreground">Is this video made for kids?</legend>
        <p className="mb-2 text-xs text-muted-foreground">YouTube requires every creator to say, to follow children’s privacy laws. Videos made for kids have comments and personalised ads turned off.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Radio name={`yt-kids-${account.id}`} checked={value?.madeForKids === true} onChange={() => set({ madeForKids: true })} label="Yes, it’s made for kids" hint="Children are the main audience." />
          <Radio name={`yt-kids-${account.id}`} checked={value?.madeForKids === false} onChange={() => set({ madeForKids: false })} label="No, it’s not made for kids" hint="Made for teenagers or adults." />
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">
          <Select value={value?.categoryId ?? "22"} onChange={(e) => set({ categoryId: e.target.value })}>
            {CATEGORIES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </Field>
        <Field label="Tags (optional)" hint={tags.length ? `${tagsLength(tags)} / ${TAGS_MAX} characters` : "Separate tags with commas. Most people find videos by title, so a few tags are enough."}>
          <Input defaultValue={tags.join(", ")} placeholder="coffee, Kampala, barista" onBlur={(e) => set({ tags: tagList(e.target.value.replace(/[<>]/g, "")) })} />
        </Field>
      </div>

      <div className="space-y-3">
        <Check label="Tell my subscribers" hint="YouTube notifies subscribers and shows the video in their feed." checked={value?.notifySubscribers ?? true} onChange={(v) => set({ notifySubscribers: v })} />
        <Check label="Includes paid promotion" hint="Product placement, sponsorship or endorsement. YouTube shows viewers a label." checked={value?.paidPromotion ?? false} onChange={(v) => set({ paidPromotion: v })} />
        <Check label="Altered or synthetic content" hint="Makes a real person seem to say or do something they didn’t, changes footage of a real event or place, or shows a realistic scene that didn’t happen. YouTube adds a label." checked={value?.alteredContent ?? false} onChange={(v) => set({ alteredContent: v })} />
      </div>
    </Card>
  );
}
