import type { ReactNode } from "react";
import { cn } from "./cn";

/** One headline number for dashboards: label, value, and an optional icon and note. */
export function StatCard({ label, value, icon, note, className }: { label: string; value: ReactNode; icon?: ReactNode; note?: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-border bg-card p-4 shadow-card", className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        {icon && <span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-accent-foreground [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">{value}</p>
      {note && <p className="mt-1.5 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
