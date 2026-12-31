import type { ReactNode } from "react";
import type { PostStatus, TargetStatus } from "../../lib/api/types";
import { cn } from "./cn";

type BadgeVariant = "default" | "secondary" | "outline" | "success" | "warning" | "destructive";

const VARIANTS: Record<BadgeVariant, string> = {
  default: "bg-accent text-accent-foreground ring-primary/20",
  secondary: "bg-muted text-muted-foreground ring-border",
  outline: "bg-card text-foreground ring-border",
  success: "bg-success/10 text-success ring-success/20",
  warning: "bg-warning/10 text-warning ring-warning/25",
  destructive: "bg-destructive/10 text-destructive ring-destructive/20",
};

export function Badge({ variant = "secondary", dot = false, children }: { variant?: BadgeVariant; dot?: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        VARIANTS[variant],
      )}
    >
      {dot && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const STATUS: Record<PostStatus | TargetStatus, BadgeVariant> = {
  draft: "secondary",
  scheduled: "default",
  publishing: "warning",
  processing: "warning",
  published: "success",
  partially_published: "warning",
  failed: "destructive",
};

export function StatusBadge({ status }: { status: PostStatus | TargetStatus }) {
  const label = status.replace("_", " ");
  return <Badge dot variant={STATUS[status]}>{label[0].toUpperCase() + label.slice(1)}</Badge>;
}
