"use client";

import { useState } from "react";
import { LuInbox } from "react-icons/lu";
import { CATEGORY, StatusBadge, TicketThread, STATUS } from "@/app/components/support/ticket-thread";
import { Card, CardHeader, Chip, cn, EmptyState, ErrorNote, focusRing, PageHeader, Select } from "@/app/components/ui";
import { RowsSkeleton } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { Page, TicketDetail, TicketStatus, TicketSummary } from "@/app/lib/api/types";
import { timeAgo } from "@/app/lib/format";

const FILTERS: (TicketStatus | "all")[] = ["open", "pending", "resolved", "closed", "all"];

export function AdminSupportView() {
  const [filter, setFilter] = useState<TicketStatus | "all">("open");
  const [selected, setSelected] = useState<string | null>(null);
  const list = useApi<Page<TicketSummary>>(`/admin/tickets${filter === "all" ? "" : `?status=${filter}`}`, { refreshInterval: 60_000 });
  const ticket = useApi<TicketDetail>(selected ? `/admin/tickets/${selected}` : null);
  const [error, setError] = useState<unknown>(null);

  async function setStatus(status: TicketStatus) {
    if (!selected) return;
    setError(null);
    try {
      await ticket.mutate(await api<TicketDetail>(`/admin/tickets/${selected}/status`, { method: "PATCH", body: { status } }), { revalidate: false });
      await list.mutate();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <div>
      <PageHeader eyebrow="Admin" title="Support" subtitle="Questions from people using Aby Socials. Your replies come from “Aby Socials support”." />
      <div role="group" aria-label="Status" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => <Chip key={f} active={filter === f} onClick={() => { setFilter(f); setSelected(null); }}>{f === "all" ? "All" : f === "pending" ? "Waiting on them" : STATUS[f].label}</Chip>)}
      </div>
      <ErrorNote error={list.error ?? error} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Card className="h-fit overflow-hidden">
          {!list.data ? <div className="p-4"><RowsSkeleton /></div> : list.data.items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">No tickets here.</p>
          ) : (
            <ul className="divide-y divide-border">
              {list.data.items.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setSelected(t.id)} aria-current={selected === t.id || undefined} className={cn("block w-full px-4 py-3 text-left hover:bg-muted/40", focusRing, selected === t.id && "bg-accent")}>
                    <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium text-foreground">{t.subject}</span><StatusBadge staff status={t.status} /></span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">{t.user?.name} · {CATEGORY[t.category]} · {timeAgo(t.lastMessageAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {!selected ? (
          <EmptyState icon={<LuInbox />} title="Choose a ticket" body="Pick a ticket on the left to read it and reply." />
        ) : !ticket.data ? <Card className="p-5"><RowsSkeleton /></Card> : (
          <Card>
            <CardHeader
              title={ticket.data.subject}
              description={`${ticket.data.user?.name} · ${ticket.data.user?.email} · ${CATEGORY[ticket.data.category]}`}
              action={
                <Select aria-label="Ticket status" value={ticket.data.status} onChange={(e) => setStatus(e.target.value as TicketStatus)} className="h-9 w-auto">
                  {(["open", "pending", "resolved", "closed"] as const).map((s) => <option key={s} value={s}>{s === "pending" ? "Waiting on them" : STATUS[s].label}</option>)}
                </Select>
              }
            />
            <div className="p-5">
              <TicketThread staff ticket={ticket.data} onReply={async (body) => {
                await ticket.mutate(await api<TicketDetail>(`/admin/tickets/${selected}/replies`, { body: { body } }), { revalidate: false });
                await list.mutate();
              }} />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
