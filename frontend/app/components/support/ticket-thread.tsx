"use client";

import { useState, type FormEvent } from "react";
import { Badge, Button, ErrorNote, Textarea } from "../ui";
import type { TicketCategory, TicketDetail, TicketStatus } from "@/app/lib/api/types";
import { dateTime } from "@/app/lib/format";
import { cn } from "../ui/cn";

export const CATEGORY: Record<TicketCategory, string> = {
  account: "Account and login",
  publishing: "Posting and scheduling",
  billing: "Billing",
  bug: "Something isn’t working",
  feature: "Idea or request",
  other: "Something else",
};

export const STATUS: Record<TicketStatus, { label: string; variant: "warning" | "default" | "success" | "secondary" }> = {
  open: { label: "Open", variant: "warning" },
  pending: { label: "Answered", variant: "default" },
  resolved: { label: "Resolved", variant: "success" },
  closed: { label: "Closed", variant: "secondary" },
};

export function StatusBadge({ status, staff }: { status: TicketStatus; staff?: boolean }) {
  // Staff see "Waiting on them" where people see "Answered".
  const label = staff && status === "pending" ? "Waiting on them" : STATUS[status].label;
  return <Badge dot variant={STATUS[status].variant}>{label}</Badge>;
}

/** A ticket's messages and a reply box, for the person and for staff. */
export function TicketThread({ ticket, staff, onReply }: { ticket: TicketDetail; staff: boolean; onReply: (body: string) => Promise<void> }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onReply(body);
      setBody("");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <ol className="space-y-3">
        {ticket.thread.map((m) => {
          const mine = staff ? m.fromStaff : !m.fromStaff;
          return (
            <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[85%] rounded-2xl px-4 py-3 text-sm", mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md border border-border bg-card")}>
                <p className={cn("mb-1 text-xs font-medium", mine ? "text-primary-foreground/80" : "text-muted-foreground")}>
                  {m.fromStaff ? (staff ? `${m.author ?? "Support"} (support)` : "Aby Socials support") : (m.author ?? "Customer")} · {dateTime(m.createdAt)}
                </p>
                <p className="whitespace-pre-wrap leading-6">{m.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {ticket.status !== "closed" ? (
        <form onSubmit={send} className="space-y-2">
          <Textarea aria-label="Your reply" value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={5000} placeholder={staff ? "Write a reply. The person sees it from “Aby Socials support”." : "Add more details or reply to support"} />
          <ErrorNote error={error} />
          <Button type="submit" size="sm" loading={busy} disabled={!body.trim()}>Send reply</Button>
        </form>
      ) : (
        <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">This ticket is closed. Open a new one if you need more help.</p>
      )}
    </div>
  );
}
