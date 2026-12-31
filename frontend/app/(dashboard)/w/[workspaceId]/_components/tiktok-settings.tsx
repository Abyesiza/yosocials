"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { Avatar, Card, ErrorNote, Field, Input, PlatformIcon, Select } from "@/app/components/ui";
import { useApi, type ApiError } from "@/app/lib/api/client";
import type { Account, TikTokCreatorInfo, TikTokOptions, TikTokPrivacyLevel } from "@/app/lib/api/types";
import { CollabInvitees, collabBlocked } from "./tiktok-collab";
import { Check, Radio, Section, Toggle } from "./tiktok-controls";
import { PhotoCoverPicker, VideoCoverPicker } from "./tiktok-cover-picker";
import { TikTokMusicPicker } from "./tiktok-music-picker";
import { useWorkspace } from "./workspace-context";

// TikTok’s own words. A post has one audience; Everyone already includes followers and friends.
const PRIVACY: Record<TikTokPrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: "Everyone",
  FOLLOWER_OF_CREATOR: "Followers",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  SELF_ONLY: "Only me",
};

const PRIVACY_HINT: Record<TikTokPrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: "Anyone on TikTok, including your followers and friends. It can appear on the For You feed. Most creators post this way.",
  FOLLOWER_OF_CREATOR: "Only people who follow this account.",
  MUTUAL_FOLLOW_FRIENDS: "Only followers this account follows back.",
  SELF_ONLY: "Only you. You can make it public later in the TikTok app.",
};

// Widest audience first, so the most common choice is the first one people see (still never preselected).
const PRIVACY_ORDER: TikTokPrivacyLevel[] = ["PUBLIC_TO_EVERYONE", "FOLLOWER_OF_CREATOR", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"];

const MUSIC_TERMS = "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en";
const BRANDED_POLICY = "https://www.tiktok.com/legal/page/global/bc-policy/en";
// Wording TikTok’s Content Sharing Guidelines require.
const DISCLOSE_REQUIRED = "You need to indicate if your content promotes yourself, a third party, or both.";
const BRANDED_NOT_PRIVATE = "Branded content visibility cannot be set to private.";

export interface MediaSummary {
  kind: "video" | "image" | null;
  durationSec: number | null;
  /** Preview URLs, in post order. */
  urls: string[];
}

export function summarizeMedia(media: { kind: "video" | "image"; durationSec: number | null; url: string; preview?: string }[]): MediaSummary {
  return { kind: media[0]?.kind ?? null, durationSec: media[0]?.durationSec ?? null, urls: media.map((m) => m.preview ?? m.url) };
}

/** Live creator details for one TikTok account, as the composer reports them. */
export interface CreatorState {
  info?: TikTokCreatorInfo;
  error?: ApiError;
}

/** Why these settings can't be posted yet; empty when ready. */
export function tiktokIssues(options: TikTokOptions | undefined, creator: CreatorState | undefined, media: MediaSummary, disclose: boolean): string[] {
  const issues: string[] = [];
  const info = creator?.info;
  if (!media.kind) issues.push("Add a video or photos for TikTok.");
  if (!options?.mode) return [...issues, "Choose how to post to TikTok."];
  const direct = options.mode === "direct";
  const video = media.kind === "video";
  if (direct) {
    // TikTok requires stopping when creator info says the account can't post now.
    if (creator?.error) issues.push(`TikTok isn’t letting this account post right now: ${creator.error.message}`);
    if (!options.privacyLevel) issues.push("Choose who can see the TikTok post.");
    if (info && !info.directPostAudited) {
      if (options.brandedContent) issues.push("Send branded content to the TikTok inbox: direct posts must be “Only me” for now.");
      else if (options.privacyLevel && options.privacyLevel !== "SELF_ONLY") issues.push("Direct TikTok posts must be “Only me” for now, or send it to the inbox.");
    }
    const max = info?.maxVideoPostDurationSec;
    if (video && max && media.durationSec && media.durationSec > max) issues.push(`This TikTok account can post videos up to ${max} seconds.`);
  }
  if (disclose && !options.brandOrganic && !options.brandedContent) issues.push(DISCLOSE_REQUIRED);
  if (options.brandedContent && options.privacyLevel === "SELF_ONLY") issues.push(BRANDED_NOT_PRIVATE);
  if (options.music && !(direct && video)) issues.push("Remove the TikTok sound: TikTok adds sounds only to videos posted directly.");
  if (options.collabInvitees?.length) {
    if (!(direct && video)) issues.push("Remove the collab invites: collabs are only for videos posted directly.");
    else if (options.privacyLevel && options.privacyLevel !== "PUBLIC_TO_EVERYONE") issues.push("Set who can see the TikTok post to Everyone: collab videos are public.");
    const blocked = collabBlocked(info?.collab);
    if (blocked) issues.push(`Remove the collab invites. ${blocked}`);
  }
  return issues;
}

/** One line describing saved settings, for read-only views. */
export function describeTikTok(o: TikTokOptions | null | undefined): string {
  if (!o?.mode) return "Posting settings not chosen yet";
  if (o.mode === "inbox") return "Sent to the TikTok inbox as a draft";
  const allowed = [o.allowComment && "comments", o.allowDuet && "Duets", o.allowStitch && "Stitches"].filter(Boolean);
  return [
    `Posted to the profile · ${o.privacyLevel ? PRIVACY[o.privacyLevel] : "audience not chosen"}`,
    allowed.length ? `allows ${allowed.join(", ")}` : "no comments, Duets or Stitches",
    o.brandedContent ? "Paid partnership" : o.brandOrganic ? "Promotional content" : null,
    o.isAigc ? "AI-generated label" : null,
    o.music ? `Sound: ${o.music.title} by ${o.music.artist}` : null,
    o.collabInvitees?.length ? `Collab with ${o.collabInvitees.map((u) => `@${u}`).join(", ")}` : null,
  ].filter(Boolean).join(" · ");
}

export function useCreatorInfo(accountId: string) {
  const { base } = useWorkspace();
  return useApi<TikTokCreatorInfo>(`${base}/accounts/${accountId}/creator-info`, { revalidateOnFocus: false });
}

/**
 * How a post goes out on one TikTok account, laid out the way TikTok's
 * Content Sharing Guidelines require: nothing is preselected for the creator.
 */
export function TikTokSettings({ account, value, onChange, media, disclose, onDisclose, onCreator }: {
  account: Pick<Account, "id" | "displayName" | "avatarUrl" | "handle">;
  value: TikTokOptions | undefined;
  onChange: (options: TikTokOptions) => void;
  media: MediaSummary;
  disclose: boolean;
  onDisclose: (on: boolean) => void;
  /** Reports the live creator details, so the composer can stop a post TikTok would refuse. */
  onCreator?: (state: CreatorState) => void;
}) {
  const { data: info, error } = useCreatorInfo(account.id);
  const report = useEffectEvent((state: CreatorState) => onCreator?.(state));
  useEffect(() => report({ info, error }), [info, error]);
  const [collabOn, setCollabOn] = useState(Boolean(value?.collabInvitees?.length));
  const set = (patch: Partial<TikTokOptions>) => onChange({ ...(value ?? { mode: "direct" }), ...patch } as TikTokOptions);
  const direct = value?.mode === "direct";
  const video = media.kind === "video";
  const limited = info ? !info.directPostAudited : false;
  const issues = tiktokIssues(value, { info, error }, media, disclose);
  const collabNote = collabBlocked(info?.collab);

  return (
    <Card className="space-y-5 p-4">
      <div className="flex items-center gap-3">
        <Avatar name={info?.nickname ?? account.displayName} src={info?.avatarUrl ?? account.avatarUrl} size={36} />
        <div className="min-w-0 flex-1 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-foreground">
            <PlatformIcon platform="tiktok" size={14} /> Posting to {info?.nickname ?? account.displayName}
          </p>
          <p className="truncate text-xs text-muted-foreground">{info?.username ? `@${info.username}` : account.handle}</p>
        </div>
      </div>
      <ErrorNote error={error} />

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-foreground">How to post</legend>
        <Radio name={`mode-${account.id}`} checked={direct} disabled={info ? !info.canDirectPost : false} onChange={() => set({ mode: "direct" })} label="Post to the profile" hint={limited ? "Posts as “Only me”: only you can see it until you make it public in the TikTok app. Your TikTok account must be private." : "Goes live on TikTok at the time you choose, with the audience and settings below."} />
        <Radio name={`mode-${account.id}`} checked={value?.mode === "inbox"} disabled={info ? !info.canUploadToInbox : false} onChange={() => onChange({ mode: "inbox", ...(value?.photoTitle && { photoTitle: value.photoTitle }), ...(value?.photoCoverIndex !== undefined && { photoCoverIndex: value.photoCoverIndex }) })} label="Send to the TikTok inbox as a draft" hint="TikTok notifies the creator, who finishes editing and posts from the app." />
      </fieldset>

      {direct && (
        <>
          {limited && (
            <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              This TikTok app isn’t audited, so direct posts are “Only me” and the TikTok account must be private (Settings and privacy → Privacy → Private account). To post publicly, send it to the TikTok inbox instead.
            </p>
          )}
          <Field
            label="Who can see this post"
            hint={value?.collabInvitees?.length && value.privacyLevel !== "PUBLIC_TO_EVERYONE"
              ? "Collab videos must be public: choose Everyone."
              : value?.privacyLevel
                ? PRIVACY_HINT[value.privacyLevel]
                : info && !info.privacyLevelOptions.includes("PUBLIC_TO_EVERYONE")
                  ? "This TikTok account is private, so it can’t post to Everyone. Make it public in the TikTok app to reach everyone."
                  : "Pick one. Everyone reaches the most people, including your followers and friends."}
          >
            <Select value={value?.privacyLevel ?? ""} onChange={(e) => set({ privacyLevel: (e.target.value || undefined) as TikTokPrivacyLevel | undefined })} aria-invalid={!value?.privacyLevel}>
              <option value="" disabled>Choose who can see it</option>
              {PRIVACY_ORDER.filter((l) => info?.privacyLevelOptions.includes(l)).map((level) => {
                const blocked = level === "SELF_ONLY" && value?.brandedContent;
                return (
                  <option key={level} value={level} disabled={blocked} title={blocked ? BRANDED_NOT_PRIVATE : undefined}>
                    {PRIVACY[level]}{blocked ? " (branded content can’t be private)" : ""}
                  </option>
                );
              })}
            </Select>
          </Field>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-foreground">Allow people to</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Check label="Comment" checked={Boolean(value?.allowComment)} disabled={info?.commentDisabled} onChange={(v) => set({ allowComment: v })} />
              {video && <Check label="Duet" checked={Boolean(value?.allowDuet)} disabled={info?.duetDisabled} onChange={(v) => set({ allowDuet: v })} />}
              {video && <Check label="Stitch" checked={Boolean(value?.allowStitch)} disabled={info?.stitchDisabled} onChange={(v) => set({ allowStitch: v })} />}
            </div>
            {(info?.commentDisabled || (video && (info?.duetDisabled || info?.stitchDisabled))) && (
              <p className="mt-1 text-xs text-muted-foreground">Greyed-out options are turned off in this account’s TikTok settings.</p>
            )}
          </fieldset>

          <fieldset className="space-y-2">
            <Toggle checked={disclose} onChange={(on) => { onDisclose(on); if (!on) set({ brandOrganic: false, brandedContent: false }); }} label="Disclose commercial content" hint="Turn this on if the post promotes a brand, product or service." />
            {disclose && (
              <div className="space-y-2 pl-1">
                <Check label="Your brand" hint="You’re promoting yourself or your own business." checked={Boolean(value?.brandOrganic)} onChange={(v) => set({ brandOrganic: v })} />
                <Check label="Branded content" hint={limited ? "Not available for direct posts from an unaudited app: branded content can’t be private. Send it to the TikTok inbox instead." : "You’re promoting another brand or a third party."} disabled={limited} checked={Boolean(value?.brandedContent)} onChange={(v) => set({ brandedContent: v, ...(v && value?.privacyLevel === "SELF_ONLY" && { privacyLevel: undefined }) })} />
                {value?.brandOrganic || value?.brandedContent ? (
                  <p className="text-xs text-muted-foreground">Your {video ? "video" : "photo"} will be labeled as “{value?.brandedContent ? "Paid partnership" : "Promotional content"}”.</p>
                ) : (
                  <p className="text-xs font-medium text-warning">{DISCLOSE_REQUIRED}</p>
                )}
              </div>
            )}
          </fieldset>

          {video && <Check label="Label as AI-generated" hint="Required by TikTok when the video is realistic and made or heavily edited with AI." checked={Boolean(value?.isAigc)} onChange={(v) => set({ isAigc: v })} />}
          {media.kind === "image" && <Check label="Add recommended music" hint="TikTok picks a sound for the photos. The creator can change it in the app." checked={Boolean(value?.autoAddMusic)} onChange={(v) => set({ autoAddMusic: v })} />}

          {video && <TikTokMusicPicker value={value?.music} onChange={(music) => set({ music })} />}

          {video && media.urls[0] && (
            <Section title="Cover (optional)">
              <VideoCoverPicker url={media.urls[0]} durationSec={media.durationSec} valueMs={value?.coverTimestampMs} onChange={(coverTimestampMs) => set({ coverTimestampMs })} />
            </Section>
          )}

          {video && info?.collab.granted && (
            <Section title="Collab (optional)">
              <Toggle
                checked={collabOn}
                disabled={Boolean(collabNote) && !collabOn}
                onChange={(on) => { setCollabOn(on); if (!on) set({ collabInvitees: undefined }); }}
                label="Invite creators to collaborate"
                hint={collabNote ?? "Up to 5 creators can join this video. It shows on each of their profiles once they accept."}
              />
              {collabOn && <CollabInvitees accountId={account.id} ownUsername={info.username} value={value?.collabInvitees ?? []} onChange={(u) => set({ collabInvitees: u.length ? u : undefined })} />}
            </Section>
          )}
        </>
      )}

      {media.kind === "image" && value?.mode && (
        <>
          {media.urls.length > 1 && (
            <Section title="Cover photo">
              <PhotoCoverPicker urls={media.urls} value={value.photoCoverIndex} onChange={(photoCoverIndex) => set({ photoCoverIndex })} />
            </Section>
          )}
          <Field label="Photo title (optional)" hint="Up to 90 characters. The post text becomes the description.">
            <Input value={value.photoTitle ?? ""} maxLength={90} onChange={(e) => set({ photoTitle: e.target.value || undefined })} />
          </Field>
        </>
      )}

      {value?.mode === "inbox" && video && <p className="text-xs text-muted-foreground">TikTok doesn’t take a caption, sound or cover with inbox videos: add them in the app when you finish the post.</p>}
      {issues.length > 0 && value?.mode && (
        <ul className="list-disc space-y-1 pl-5 text-xs text-warning" aria-live="polite">
          {issues.map((i) => <li key={i}>{i}</li>)}
        </ul>
      )}
      {value?.mode && <ConsentLine direct={direct} branded={Boolean(direct && value.brandedContent)} />}
    </Card>
  );
}

/** The consent declaration TikTok requires next to the publish button. */
function ConsentLine({ direct, branded }: { direct: boolean; branded: boolean }) {
  const link = "font-medium text-primary underline-offset-4 hover:underline";
  return (
    <p className="text-xs text-muted-foreground">
      {direct ? "By posting, you agree to TikTok’s " : "By sending, you agree to TikTok’s "}
      {branded && <><a className={link} href={BRANDED_POLICY} target="_blank" rel="noopener noreferrer">Branded Content Policy</a> and </>}
      <a className={link} href={MUSIC_TERMS} target="_blank" rel="noopener noreferrer">Music Usage Confirmation</a>.
      {direct && " After it’s published, it can take a few minutes for the post to appear on the profile."}
    </p>
  );
}

/** Keeps each TikTok account's "disclose commercial content" switch, which isn't itself sent. */
export function useDisclosure() {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return {
    isOpen: (id: string, options?: TikTokOptions) => open[id] ?? Boolean(options?.brandOrganic || options?.brandedContent),
    set: (id: string, on: boolean) => setOpen((o) => ({ ...o, [id]: on })),
  };
}
