"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LuArrowLeft } from "react-icons/lu";
import { Button, Card, CardHeader, EmptyState, ErrorNote, PageHeader, platformLabel, StatusBadge, StickyColumn } from "@/app/components/ui";
import { FeedSkeleton, PageHeaderSkeleton } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { PlatformInfo, Post, PublishOutcome, RemoveTargetResult } from "@/app/lib/api/types";
import { dateTime } from "@/app/lib/format";
import { MediaPicker, toMediaBody, type DraftMedia } from "./media-picker";
import { resolveZone } from "./calendar-utils";
import { EDITABLE, TargetCard } from "./target-card";
import { summarizeMedia } from "./tiktok-settings";
import { useWorkspace } from "./workspace-context";

export function PostView() {
  const { postId } = useParams<{ postId: string }>();
  const { base, href, can, workspace } = useWorkspace();
  const zone = resolveZone(workspace?.audienceTimeZone);
  const router = useRouter();
  const { data: post, error, mutate } = useApi<Post>(`${base}/posts/${postId}`);
  const { data: caps } = useApi<PlatformInfo[]>("/integrations");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const processing = post?.targets.some((t) => t.status === "processing") ?? false;
  const loadedId = post?.id;

  // TikTok finishes posts on its own time; check in while this page is open.
  useEffect(() => {
    if (!processing || !loadedId) return;
    const tick = () => api(`${base}/posts/${loadedId}/sync`, { method: "POST" }).then(() => mutate()).catch(() => undefined);
    const timer = setInterval(tick, 15_000);
    void tick();
    return () => clearInterval(timer);
  }, [processing, loadedId, base, mutate]);

  if (error) return <EmptyState title="Post not found" body={error.message} />;
  if (!post) return <><PageHeaderSkeleton /><FeedSkeleton count={2} /></>;

  async function run(label: string, call: () => Promise<unknown>) {
    setBusy(label);
    setActionError(null);
    try {
      await call();
      await mutate();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(null);
    }
  }

  const publishNow = () =>
    run("publish", async () => {
      const outcomes = await api<PublishOutcome[]>(`${base}/posts/${post.id}/publish`, { method: "POST" });
      // Accounts publish independently: show the ones that went out, then any that didn’t.
      await mutate();
      const failed = outcomes.filter((o) => o.error);
      if (failed.length) throw new Error(failed.map((f) => f.error).join("\n"));
    });

  const remove = () => {
    if (!confirm("Delete this post from Aby Socials? Anything already published stays live on its platform. This can’t be undone.")) return;
    void run("delete", async () => {
      await api(`${base}/posts/${post.id}`, { method: "DELETE" });
      router.push(href());
    });
  };

  const removeTarget = (targetId: string, name: string) => {
    const last = post.targets.length === 1;
    const message = last
      ? `Delete the ${name} version? It’s the only one, so the whole post is deleted. This can’t be undone.`
      : `Delete the ${name} version? The other accounts keep theirs. This can’t be undone.`;
    if (!confirm(message)) return;
    void run(`remove-${targetId}`, async () => {
      const left = await api<RemoveTargetResult>(`${base}/posts/${post.id}/targets/${targetId}`, { method: "DELETE" });
      if (left.postDeleted) router.push(href());
    });
  };

  const editor = can("editor");
  const has = (s: string) => post.targets.some((t) => t.status === s);
  const unpublished = post.targets.some((t) => EDITABLE.includes(t.status));
  const summary = summarizeMedia(post.media);
  const mediaEditable = editor && post.targets.every((t) => EDITABLE.includes(t.status));
  const postPlatforms = [...new Set(post.targets.map((t) => t.account.platform))];
  const platformCaps = (caps ?? []).filter((c) => postPlatforms.includes(c.platform));
  const saveMedia = (media: DraftMedia[]) => run("media", () => api(`${base}/posts/${post.id}`, { method: "PATCH", body: { media: toMediaBody(media, postPlatforms) } }));

  return (
    <div>
      <Link href={href()} className="mb-4 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><LuArrowLeft className="h-4 w-4" aria-hidden /> Back to Home</Link>
      <PageHeader eyebrow={post.source === "agent" ? "Planned by AI" : "Post"} title={post.title ?? "Post"} subtitle={`Created ${dateTime(post.createdAt)}`} />
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid content-start grid-cols-1 gap-4 lg:grid-cols-2">
          {(post.media.length > 0 || mediaEditable) && (
            <div className="lg:col-span-2">
              <MediaPicker media={post.media} onChange={saveMedia} platforms={platformCaps} disabled={!mediaEditable || busy === "media" || !caps} />
            </div>
          )}
          {post.targets.map((t) => (
            <TargetCard
              key={t.id}
              target={t}
              editable={editor && EDITABLE.includes(t.status)}
              saving={busy === `save-${t.id}`}
              media={summary}
              postMedia={post.media}
              zone={zone}
              onReschedule={async (scheduledAt) => {
                await api(`${base}/posts/${post.id}/targets/${t.id}`, { method: "PATCH", body: { scheduledAt } });
                await mutate();
              }}
              onSave={(changes) => run(`save-${t.id}`, () => api(`${base}/posts/${post.id}/targets/${t.id}`, { method: "PATCH", body: changes }))}
              onRemove={() => removeTarget(t.id, `${t.account.displayName} (${platformLabel(t.account.platform)})`)}
              removing={busy === `remove-${t.id}`}
            />
          ))}
        </div>
        <StickyColumn label="Post status" className="space-y-4">
          <Card>
            <CardHeader title="Status" action={<StatusBadge status={post.status} />} />
            <div className="space-y-2 p-5">
              <ErrorNote error={actionError} />
              {editor && unpublished ? (
                <>
                  {has("draft") && <Button className="w-full" loading={busy === "schedule"} onClick={() => run("schedule", () => api(`${base}/posts/${post.id}/schedule`, { method: "POST", body: {} }))}>Approve and schedule</Button>}
                  <Button className="w-full" variant={has("draft") ? "outline" : "primary"} loading={busy === "publish"} onClick={publishNow}>Publish now</Button>
                  {has("scheduled") && <Button className="w-full" variant="outline" loading={busy === "unschedule"} onClick={() => run("unschedule", () => api(`${base}/posts/${post.id}/unschedule`, { method: "POST" }))}>Move back to drafts</Button>}
                  <Button className="w-full" variant="destructive-ghost" loading={busy === "delete"} onClick={remove}>Delete post</Button>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{unpublished ? "Only editors can schedule or publish this post. Ask a workspace admin for access." : "This post is published on every account."}</p>
              )}
            </div>
          </Card>
        </StickyColumn>
      </div>
    </div>
  );
}
