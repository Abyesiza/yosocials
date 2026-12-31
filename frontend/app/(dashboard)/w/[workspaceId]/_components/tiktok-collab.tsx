"use client";

import { useState, type FormEvent } from "react";
import { LuExternalLink, LuUsers, LuX } from "react-icons/lu";
import { Badge, Button, ErrorNote, Input } from "@/app/components/ui";
import { api, useApi } from "@/app/lib/api/client";
import type { TikTokCollabEligibility, TikTokCollabInvitation, TikTokCollabInvitee, TikTokCollabStatus } from "@/app/lib/api/types";
import { useWorkspace } from "./workspace-context";

const MAX = 5;
const USERNAME = /^[A-Za-z0-9_.]{2,24}$/;

const STATUS: Record<TikTokCollabStatus, { label: string; variant: "secondary" | "success" | "warning" | "destructive" | "outline" }> = {
  pending: { label: "Invited", variant: "warning" },
  accepted: { label: "Joined", variant: "success" },
  declined: { label: "Declined", variant: "destructive" },
  exited: { label: "Left", variant: "outline" },
  deleted: { label: "Removed", variant: "outline" },
};

/** Why collabs can't be offered for this account, or null when they can. */
export function collabBlocked(c: TikTokCollabEligibility | undefined): string | null {
  if (!c?.granted) return null;
  if (!c.eligible) return "TikTok lets accounts start collabs once they have 50,000 followers.";
  if (c.limitReached) return "This account has used its collabs for this month on TikTok.";
  return null;
}

/** Up to 5 TikTok usernames, each checked with TikTok as it’s added. */
export function CollabInvitees({ accountId, ownUsername, value, onChange }: { accountId: string; ownUsername: string | null; value: string[]; onChange: (usernames: string[]) => void }) {
  const { base } = useWorkspace();
  const [draft, setDraft] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    const name = draft.trim().replace(/^@/, "");
    setError(null);
    if (!USERNAME.test(name)) return setError("Enter a TikTok username: 2 to 24 letters, numbers, _ or .");
    if (name.toLowerCase() === ownUsername?.toLowerCase()) return setError("You can’t invite your own account.");
    if (value.some((v) => v.toLowerCase() === name.toLowerCase())) return setError(`@${name} is already invited.`);
    setChecking(true);
    try {
      const res = await api<{ username: string; valid: boolean }>(`${base}/tiktok/accounts/${accountId}/collab/usernames/${encodeURIComponent(name)}`);
      if (!res.valid) return setError(`We couldn’t find @${name} on TikTok. Check the spelling.`);
      onChange([...value, res.username]);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn’t check that username. Try again.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Invited creators">
          {value.map((u) => (
            <li key={u} className="inline-flex items-center gap-1 rounded-full bg-muted py-1 pl-3 pr-1 text-sm font-medium text-foreground">
              @{u}
              <button type="button" aria-label={`Remove @${u}`} onClick={() => onChange(value.filter((v) => v !== u))} className="grid h-8 w-8 place-items-center rounded-full hover:bg-background">
                <LuX className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length < MAX && (
        <form onSubmit={add} className="flex gap-2">
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="username" aria-label="TikTok username to invite" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="flex-1" />
          <Button type="submit" size="sm" variant="outline" loading={checking} disabled={!draft.trim()}>Invite</Button>
        </form>
      )}
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">{value.length} of {MAX} invited. TikTok sends the invites when the video is published, and each creator decides whether to join.</p>
    </div>
  );
}

/** How each invited creator answered, on a published collab video. */
export function CollabStatus({ accountId, itemId }: { accountId: string; itemId: string }) {
  const { base } = useWorkspace();
  const { data, error } = useApi<TikTokCollabInvitee[]>(`${base}/tiktok/accounts/${accountId}/collab/videos/${itemId}/invitees`, { revalidateOnFocus: false, refreshInterval: 60_000 });
  if (error) return <ErrorNote error={error} />;
  if (!data?.length) return null;
  return (
    <div className="mt-3 space-y-1.5">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground"><LuUsers className="h-3.5 w-3.5" aria-hidden /> Collab invites</p>
      <ul className="flex flex-wrap gap-2">
        {data.map((i) => (
          <li key={i.username} className="inline-flex items-center gap-1.5 text-xs text-foreground">@{i.username} <Badge variant={STATUS[i.status].variant}>{STATUS[i.status].label}</Badge></li>
        ))}
      </ul>
    </div>
  );
}

/** Collab invitations a connected TikTok account received, to accept or decline here. */
export function CollabInvitations({ accountId }: { accountId: string }) {
  const { base, can } = useWorkspace();
  const [open, setOpen] = useState(false);
  const url = `${base}/tiktok/accounts/${accountId}/collab/invitations`;
  const { data, error, mutate } = useApi<TikTokCollabInvitation[]>(open ? url : null, { revalidateOnFocus: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const pending = (data ?? []).filter((i) => i.status === "pending");

  async function respond(itemId: string, accept: boolean) {
    setBusy(`${itemId}-${accept}`);
    setActionError(null);
    try {
      await api(`${url}/${itemId}/respond`, { body: { accept } });
      await mutate();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(null);
    }
  }

  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><LuUsers className="h-4 w-4" aria-hidden /> Collab invitations</Button>;
  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
      <p className="font-semibold text-foreground">Collab invitations</p>
      <ErrorNote error={error ?? actionError} />
      {data && pending.length === 0 && <p className="text-xs text-muted-foreground">No invitations waiting. When a creator invites this account to a collab, it appears here.</p>}
      {pending.map((i) => (
        <div key={i.itemId} className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1">{i.from ? `@${i.from}` : "A creator"} invited this account</span>
          {i.videoUrl && <a href={i.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-primary sm:min-h-0">View video <LuExternalLink className="h-3 w-3" aria-hidden /></a>}
          {can("editor") && (
            <>
              <Button size="sm" loading={busy === `${i.itemId}-true`} onClick={() => respond(i.itemId, true)}>Join collab</Button>
              <Button size="sm" variant="ghost" loading={busy === `${i.itemId}-false`} onClick={() => respond(i.itemId, false)}>Decline</Button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
