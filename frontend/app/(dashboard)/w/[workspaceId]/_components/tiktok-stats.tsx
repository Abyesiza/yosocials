"use client";

import { useApi } from "@/app/lib/api/client";
import { CollabInvitations } from "./tiktok-collab";
import { useWorkspace } from "./workspace-context";

/** Collab invitations for a TikTok account, shown only once TikTok allows collabs for it. */
export function TikTokCollabEntry({ accountId }: { accountId: string }) {
  const { base } = useWorkspace();
  const { data } = useApi<{ collab: boolean }>(`${base}/tiktok/accounts/${accountId}/stats`, { revalidateOnFocus: false });
  if (!data?.collab) return null;
  return <div className="mt-3"><CollabInvitations accountId={accountId} /></div>;
}
