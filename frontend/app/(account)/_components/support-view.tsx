"use client";

import { useState, type FormEvent } from "react";
import { LuLifeBuoy, LuPlus } from "react-icons/lu";
import { CATEGORY, StatusBadge, TicketThread } from "@/app/components/support/ticket-thread";
import { Button, Card, CardHeader, cn, EmptyState, ErrorNote, Field, focusRing, Input, PageHeader, Select, Textarea } from "@/app/components/ui";
import { RowsSkeleton } from "@/app/components/skeletons";
import { api, useApi } from "@/app/lib/api/client";
import type { Page, TicketCategory, TicketDetail, TicketSummary } from "@/app/lib/api/types";
import { timeAgo } from "@/app/lib/format";
import { SITE } from "@/app/lib/site";

/** A person's support tickets: ask a question, follow the replies. */
export function SupportView() {
  const list = useApi<Page<TicketSummary>>("/support/tickets");
  const [selected, setSelected] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const ticket = useApi<TicketDetail>(selected ? `/support/tickets/${selected}` : null);
  const showForm = composing || (list.data && list.data.items.length === 0);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="Help"
        title="Help and support"
        subtitle={<>Ask us anything about Aby Socials here, or email <a href={`mailto:${SITE.email.support}`} className="text-foreground underline">{SITE.email.support}</a>. We usually reply within one working day.</>}
        actions={!showForm && <Button onClick={() => { setComposing(true); setSelected(null); }}><LuPlus className="h-4 w-4" aria-hidden /> New question</Button>}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <Card className="h-fit overflow-hidden">
          <CardHeader title="Your questions" icon={<LuLifeBuoy />} />
          {!list.data ? <div className="p-4"><RowsSkeleton rows={2} /></div> : list.data.items.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">No questions yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {list.data.items.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => { setSelected(t.id); setComposing(false); }} aria-current={selected === t.id || undefined} className={cn("block w-full px-4 py-3 text-left hover:bg-muted/40", focusRing, selected === t.id && "bg-accent")}>
                    <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium text-foreground">{t.subject}</span><StatusBadge status={t.status} /></span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{CATEGORY[t.category]} · {timeAgo(t.lastMessageAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {showForm ? (
          <NewTicket onCreated={async (t) => { await list.mutate(); setComposing(false); setSelected(t.id); }} onCancel={list.data?.items.length ? () => setComposing(false) : undefined} />
        ) : !selected ? (
          <EmptyState icon={<LuLifeBuoy />} title="Choose a question" body="Pick one on the left to see the replies, or ask something new." />
        ) : !ticket.data ? <Card className="p-5"><RowsSkeleton /></Card> : (
          <Card>
            <CardHeader title={ticket.data.subject} description={CATEGORY[ticket.data.category]} action={
              ticket.data.status !== "closed" && <Button size="sm" variant="ghost" onClick={async () => { await ticket.mutate(await api<TicketDetail>(`/support/tickets/${selected}/close`, { method: "PATCH" }), { revalidate: false }); await list.mutate(); }}>Close question</Button>
            } />
            <div className="p-5">
              <TicketThread staff={false} ticket={ticket.data} onReply={async (body) => {
                await ticket.mutate(await api<TicketDetail>(`/support/tickets/${selected}/replies`, { body: { body } }), { revalidate: false });
                await list.mutate();
              }} />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

function NewTicket({ onCreated, onCancel }: { onCreated: (t: TicketDetail) => void; onCancel?: () => void }) {
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState<TicketCategory | "">("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(await api<TicketDetail>("/support/tickets", { body: { subject, category, body } }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Ask a question" description="Tell us what happened and we’ll get back to you here." />
      <form onSubmit={submit} className="space-y-4 p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="My TikTok post is stuck" required /></Field>
          <Field label="What’s it about">
            <Select value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)} required>
              <option value="" disabled>Choose a topic</option>
              {(Object.keys(CATEGORY) as TicketCategory[]).map((c) => <option key={c} value={c}>{CATEGORY[c]}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Details" hint="Which account, which post, and what you expected to happen. Don’t share passwords.">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} maxLength={5000} required />
        </Field>
        <ErrorNote error={error} />
        <div className="flex gap-2">
          <Button type="submit" loading={busy} disabled={!subject.trim() || !category || body.trim().length < 10}>Send question</Button>
          {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
        </div>
      </form>
    </Card>
  );
}
