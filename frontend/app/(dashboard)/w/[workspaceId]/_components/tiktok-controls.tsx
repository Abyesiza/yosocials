"use client";

import type { ReactNode } from "react";
import { cn } from "@/app/components/ui";

/** Form controls for the TikTok post settings, sized for 44px tap targets on phones. */

export function Radio({ name, checked, disabled, disabledHint, onChange, label, hint }: { name: string; checked: boolean; disabled?: boolean; disabledHint?: string; onChange: () => void; label: string; hint: ReactNode }) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm transition-colors", checked && "border-primary bg-primary/5", disabled && "cursor-not-allowed opacity-50")}>
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
      <span>
        <span className="block font-semibold text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{disabled ? (disabledHint ?? "Not allowed for this account. Reconnect it and allow every permission.") : hint}</span>
      </span>
    </label>
  );
}

export function Check({ label, hint, title, checked, disabled, onChange }: { label: string; hint?: ReactNode; title?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label title={title} className={cn("flex min-h-11 cursor-pointer items-start gap-2 text-sm sm:min-h-0", disabled && "cursor-not-allowed opacity-50")}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
      <span>
        <span className="font-medium text-foreground">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-start justify-between gap-4 text-sm", disabled && "cursor-not-allowed opacity-50")}>
      <span>
        <span className="block font-semibold text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-muted transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5 motion-reduce:after:transition-none" />
    </label>
  );
}

/** A titled group inside the TikTok card. */
export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
