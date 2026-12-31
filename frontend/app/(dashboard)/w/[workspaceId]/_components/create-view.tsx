"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { LuCheck, LuEye, LuSparkles } from "react-icons/lu";
import { Button, ButtonLink, Card, cn, EmptyState, ErrorNote, focusRing, PageHeader, StickyBar, StickyColumn, Textarea } from "@/app/components/ui";
import { FormSkeleton } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { Account, PlatformInfo, Post, PublishOutcome, TikTokOptions, VariantsResult, YouTubeCreatorInfo } from "@/app/lib/api/types";
import { graphemes, toLocalInput } from "@/app/lib/format";
import { AccountPicker } from "./account-picker";
import { MediaPicker, toMediaBody, type DraftMedia } from "./media-picker";
import { lengthFor, PlatformPreview } from "./platform-preview";
import { resolveZone } from "./calendar-utils";
import { RoleGate } from "./role-gate";
import { SuggestedTimes } from "./suggested-times";
import { summarizeMedia, tiktokIssues, TikTokSettings, useDisclosure, type CreatorState } from "./tiktok-settings";
import { WhenPicker, type When } from "./when-picker";
import { youtubeIssues, youtubeMedia, YouTubeSettings, type YouTubeDraft } from "./youtube-settings";
import { useWorkspace } from "./workspace-context";

const isFuture = (local: string) => new Date(local).getTime() > Date.now();
const isoOf = (local: string) => {
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const SUBMIT_LABEL: Record<When, string> = { now: "Publish now", schedule: "Schedule post", draft: "Save draft" };

export function CreateView() {
  return (
    <RoleGate role="editor" skeleton={<FormSkeleton fields={4} />}>
      <Composer />
    </RoleGate>
  );
}

function Composer() {
  const { base, href, can, workspace } = useWorkspace();
  const zone = resolveZone(workspace?.audienceTimeZone);
  const router = useRouter();
  const { data: accounts } = useApi<Account[]>(`${base}/accounts`);
  const { data: caps } = useApi<PlatformInfo[]>("/integrations");
  const capOf = useMemo(() => new Map((caps ?? []).map((c) => [c.platform, c])), [caps]);

  const [selected, setSelected] = useState<string[]>([]);
  const [body, setBody] = useState("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [media, setMedia] = useState<DraftMedia[]>([]);
  const [tiktok, setTiktok] = useState<Record<string, TikTokOptions>>({});
  const disclosure = useDisclosure();
  const [creators, setCreators] = useState<Record<string, CreatorState>>({});
  const reportCreator = useCallback((id: string, state: CreatorState) => setCreators((c) => ({ ...c, [id]: state })), []);
  const [youtube, setYoutube] = useState<Record<string, YouTubeDraft>>({});
  const [channels, setChannels] = useState<Record<string, YouTubeCreatorInfo | undefined>>({});
  const reportChannel = useCallback((id: string, info: YouTubeCreatorInfo | undefined) => setChannels((c) => ({ ...c, [id]: info })), []);
  // The calendar links here with `?at=<ISO>` for the slot that was clicked.
  const at = useSearchParams().get("at");
  const preset = at && isFuture(at) ? new Date(at) : null;
  const [when, setWhen] = useState<When>(preset ? "schedule" : "now");
  const [scheduledAt, setScheduledAt] = useState(() => toLocalInput(preset ?? new Date(Date.now() + 3_600_000)));
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<"submit" | "ai" | null>(null);

  if (!accounts) return <FormSkeleton fields={4} />;
  if (accounts.length === 0) {
    return (
      <EmptyState
        title="Connect an account first"
        body="Posts go out through the accounts connected to this workspace."
        action={can("admin") && <ButtonLink href={href("/accounts")}>Connect an account</ButtonLink>}
      />
    );
  }

  const chosen = accounts.filter((a) => selected.includes(a.id));
  const chosenPlatforms = [...new Set(chosen.map((a) => a.platform))];
  const chosenCaps = chosenPlatforms.flatMap((p) => capOf.get(p) ?? []);
  const textFor = (a: Account) => overrides[a.id] ?? body;
  const tooLong = chosen.some((a) => lengthFor(textFor(a), capOf.get(a.platform)) > (capOf.get(a.platform)?.maxTextLength ?? Infinity));
  const summary = summarizeMedia(media);
  const tiktokAccounts = chosen.filter((a) => a.platform === "tiktok");
  const youtubeAccounts = chosen.filter((a) => a.platform === "youtube");
  const ytMedia = youtubeMedia(media);
  // Drafts can be saved unfinished; posting and scheduling need every TikTok and YouTube setting.
  // Accounts on the same platform share reasons, so each shows once.
  const blockers = when === "draft" ? [] : [...new Set([
    ...tiktokAccounts.flatMap((a) => tiktokIssues(tiktok[a.id], creators[a.id], summary, disclosure.isOpen(a.id, tiktok[a.id]))),
    ...youtubeAccounts.flatMap((a) => youtubeIssues(youtube[a.id], ytMedia, textFor(a), channels[a.id])),
  ])];
  // The API only takes complete YouTube settings; an unfinished draft saves without them.
  const ytOptions = (id: string) => {
    const o = youtube[id];
    return o?.privacy && typeof o.madeForKids === "boolean" ? o : undefined;
  };

  async function run(kind: "submit" | "ai", task: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  const draftWithAi = () =>
    run("ai", async () => {
      const result = await api<VariantsResult>(`${base}/agent/variants`, { body: { idea: body, accountIds: selected } });
      setOverrides(Object.fromEntries(result.variants.map((v) => [v.accountId, v.text])));
    });

  const submit = () =>
    run("submit", async () => {
      if (when === "schedule" && !isFuture(scheduledAt)) throw new Error("Choose a time in the future.");
      const post = await api<Post>(`${base}/posts`, {
        body: {
          body,
          media: toMediaBody(media, chosenPlatforms),
          ...(when === "schedule" && { scheduledAt: new Date(scheduledAt).toISOString() }),
          targets: chosen.map((a) => ({
            accountId: a.id,
            ...(overrides[a.id] !== undefined && overrides[a.id] !== body && { text: overrides[a.id] }),
            ...(tiktok[a.id]?.mode && { options: tiktok[a.id] }),
            ...(a.platform === "youtube" && ytOptions(a.id) && { options: ytOptions(a.id) }),
          })),
        },
      });
      if (when === "now") await api<PublishOutcome[]>(`${base}/posts/${post.id}/publish`, { method: "POST" });
      router.push(href(`/posts/${post.id}`));
    });

  return (
    <div>
      <PageHeader eyebrow="Compose" title="Create post" subtitle="Write once, then tune it for each platform." />
      {/* Steps take the width; the preview follows the page beside them, and the publish bar stays on screen. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <div>
          <Step n={1} title="Choose accounts" done={chosen.length > 0}>
            <AccountPicker accounts={accounts} selected={selected} onChange={setSelected} hideLabel />
          </Step>
          <Step n={2} title="Write your post" done={Boolean(body.trim()) && !tooLong}>
            <Card className="p-4 focus-within:border-primary/50 focus-within:ring-4 focus-within:ring-primary/10">
              <Textarea aria-label="Post text" value={body} onChange={(e) => setBody(e.target.value)} placeholder="What do you want to share?" rows={8} maxLength={10_000} className="border-0 px-0 text-[15px] shadow-none focus-visible:ring-0 focus-visible:ring-offset-0" />
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-3">
                <Button variant="ghost" size="sm" onClick={draftWithAi} loading={busy === "ai"} disabled={!body.trim() || chosen.length === 0} className="text-primary hover:bg-accent">
                  <LuSparkles className="h-4 w-4" aria-hidden /> Write for each platform with AI
                </Button>
                <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{graphemes(body)} characters</span>
              </div>
            </Card>
          </Step>
          <Step n={3} title={youtubeAccounts.length ? "Add media and video details" : "Add media"} done={media.length > 0}>
            <div className="space-y-4">
              <MediaPicker media={media} onChange={setMedia} platforms={chosenCaps} />
              {tiktokAccounts.map((a) => (
                <TikTokSettings
                  key={a.id}
                  account={a}
                  value={tiktok[a.id]}
                  onChange={(options) => setTiktok((t) => ({ ...t, [a.id]: options }))}
                  media={summary}
                  disclose={disclosure.isOpen(a.id, tiktok[a.id])}
                  onDisclose={(on) => disclosure.set(a.id, on)}
                  onCreator={(state) => reportCreator(a.id, state)}
                />
              ))}
              {youtubeAccounts.map((a) => (
                <YouTubeSettings
                  key={a.id}
                  account={a}
                  value={youtube[a.id]}
                  onChange={(options) => setYoutube((y) => ({ ...y, [a.id]: options }))}
                  media={ytMedia}
                  text={textFor(a)}
                  onInfo={(info) => reportChannel(a.id, info)}
                />
              ))}
            </div>
          </Step>
          <Step n={4} title="Choose when" done={chosen.length > 0 && Boolean(body.trim()) && (when !== "schedule" || isFuture(scheduledAt))} last>
            <WhenPicker when={when} onWhen={setWhen} scheduledAt={scheduledAt} onScheduledAt={setScheduledAt}>
              {chosen.length > 0 && (
                <SuggestedTimes accounts={chosen} caps={chosenCaps} zone={zone} selected={isoOf(scheduledAt)} onPick={(iso) => setScheduledAt(toLocalInput(new Date(iso)))} />
              )}
            </WhenPicker>
          </Step>
              <PublishBar
                label={SUBMIT_LABEL[when]}
                verb={when === "schedule" ? "schedule" : "publish"}
                blockers={blockers}
                error={error}
                count={chosen.length}
                busy={busy === "submit"}
                disabled={chosen.length === 0 || !body.trim() || tooLong || blockers.length > 0}
                onSubmit={submit}
              />
        </div>
        <StickyColumn label="Preview per platform" className="space-y-3">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-foreground">Preview</h2>
            <p className="text-xs text-muted-foreground">How your post looks on each platform. Customise any version.</p>
          </div>
          {chosen.length === 0 && <EmptyState icon={<LuEye />} title="Choose accounts to see previews" body="Each platform shows its own character limit." />}
          {chosen.map((a) => (
            <PlatformPreview
              key={a.id}
              account={a}
              cap={capOf.get(a.platform)}
              text={textFor(a)}
              mediaCount={media.length}
              media={media}
              custom={overrides[a.id] !== undefined}
              onCustomize={() => setOverrides((o) => ({ ...o, [a.id]: body }))}
              onReset={() => setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([id]) => id !== a.id)))}
              onChange={(text) => setOverrides((o) => ({ ...o, [a.id]: text }))}
            />
          ))}
        </StickyColumn>
      </div>
    </div>
  );
}

type PublishBarProps = { label: string; verb: string; blockers: string[]; error: unknown; count: number; busy: boolean; disabled: boolean; onSubmit: () => void };

/** The one action of the page: a compact bar that stays on screen, with what's still missing a tap away. */
function PublishBar({ label, verb, blockers, error, count, busy, disabled, onSubmit }: PublishBarProps) {
  const [open, setOpen] = useState(false);
  const more = blockers.length - 1;
  return (
    <StickyBar className="p-3 md:ml-12">
      <div className={cn("grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none", open && more > 0 ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
        <ul id="publish-blockers" className="space-y-1.5 overflow-hidden px-1 text-sm text-muted-foreground">
          {blockers.map((b) => <li key={b} className="flex gap-2"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />{b}</li>)}
          <li aria-hidden className="h-1.5" />
        </ul>
      </div>
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* A wrapper, because disabled buttons don’t show a hover title; TikTok asks for one. */}
        <span title={blockers[0]} className="inline-block">
          <Button onClick={onSubmit} loading={busy} disabled={disabled} size="lg">{label}</Button>
        </span>
        <div className="min-w-0 flex-1 text-sm">
          {blockers.length === 0 ? (
            <p className="text-muted-foreground">{count === 0 ? "Choose at least one account." : `Goes to ${count} ${count === 1 ? "account" : "accounts"}.`}</p>
          ) : (
            <p className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
              <span className="font-medium text-foreground">Before you can {verb}:</span>
              {!open && <span>{blockers[0]}</span>}
              {more > 0 && (
                <button type="button" aria-expanded={open} aria-controls="publish-blockers" onClick={() => setOpen((o) => !o)} className={cn("rounded font-medium text-primary hover:underline", focusRing)}>
                  {open ? "Show less" : `${more} more`}
                </button>
              )}
            </p>
          )}
        </div>
      </div>
    </StickyBar>
  );
}

/** One numbered step of the composer, joined to the next by a line. */
function Step({ n, title, done, last, children }: { n: number; title: string; done: boolean; last?: boolean; children: ReactNode }) {
  return (
    <section aria-label={title} className="relative flex gap-4 pb-8">
      {!last && <span aria-hidden className="absolute bottom-0 left-[15px] top-9 w-px bg-border" />}
      <span aria-hidden className={cn("relative grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ring-4 ring-canvas", done ? "bg-primary text-primary-foreground" : "border border-border bg-card text-muted-foreground")}>
        {done ? <LuCheck className="h-4 w-4" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="mb-3 mt-1 text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>
        {children}
      </div>
    </section>
  );
}
