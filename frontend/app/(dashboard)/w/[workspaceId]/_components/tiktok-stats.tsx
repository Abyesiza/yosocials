"use client";

import { useApi } from "@/app/lib/api/client";
import { CollabInvitations } from "./tiktok-collab";
import { useWorkspace } from "./workspace-context";

/** Collab invitations for a TikTok account, or how to turn collabs on. */
export function TikTokCollabEntry({ accountId }: { accountId: string }) {
  const { base } = useWorkspace();
  const { data } = useApi<{ collab: boolean }>(`${base}/tiktok/accounts/${accountId}/stats`, { revalidateOnFocus: false });
  if (!data) return null;
  if (!data.collab) {
    // Connected before collabs were approved: TikTok only grants new permissions on a fresh sign-in.
    return <p className="mt-3 rounded-xl bg-accent px-3 py-2 text-xs text-accent-foreground">To post collab videos, connect this TikTok account again: Connect an account → TikTok, and allow every permission.</p>;
  }
  return <div className="mt-3"><CollabInvitations accountId={accountId} /></div>;
}
