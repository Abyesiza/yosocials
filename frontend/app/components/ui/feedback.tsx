import type { ReactNode } from "react";
import { LuCircleAlert, LuInbox } from "react-icons/lu";

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : String(error);
  return (
    <p
      role="alert"
      className="flex items-start gap-2 whitespace-pre-line rounded-xl border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
    >
      <LuCircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {message}
    </p>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-14 text-center shadow-card">
      <span aria-hidden className="mb-1 grid h-12 w-12 place-items-center rounded-2xl bg-accent text-accent-foreground ring-8 ring-accent/40 [&>svg]:h-5 [&>svg]:w-5">
        {icon ?? <LuInbox />}
      </span>
      <p className="text-base font-semibold tracking-tight text-foreground">{title}</p>
      {body && <p className="max-w-md text-sm leading-6 text-muted-foreground">{body}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
