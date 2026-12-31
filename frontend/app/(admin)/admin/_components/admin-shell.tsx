"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LuArrowLeft, LuBuilding2, LuChartColumn, LuLifeBuoy, LuMenu, LuShieldCheck, LuUsers, LuX } from "react-icons/lu";
import { ProfileMenu } from "@/app/components/profile-menu";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { ButtonLink, cn, EmptyState, focusRing } from "@/app/components/ui";
import { useApi } from "@/app/lib/api/client";
import type { Me, Page, TicketSummary } from "@/app/lib/api/types";

const NAV = [
  { href: "/admin", label: "Overview", Icon: LuChartColumn },
  { href: "/admin/users", label: "People", Icon: LuUsers },
  { href: "/admin/workspaces", label: "Workspaces", Icon: LuBuilding2 },
  { href: "/admin/support", label: "Support", Icon: LuLifeBuoy },
];

export const isAdmin = (me: Me | undefined) => me?.user.platformRole === "admin" || me?.user.platformRole === "super_admin";

/** The admin area: a sidebar like the workspace dashboard (a drawer on phones), shown only to admins. The API checks too. */
export function AdminShell({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useApi<Me>("/me");
  const allowed = isAdmin(me);
  const [open, setOpen] = useState(false);

  // Escape closes the drawer; following a link closes it too (onClose on each link).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="min-h-screen bg-canvas">
      {allowed && open && <div aria-hidden className="fixed inset-0 z-30 bg-foreground/30 lg:hidden" onClick={() => setOpen(false)} />}
      {allowed && <AdminSidebar open={open} onClose={() => setOpen(false)} me={me!} />}
      <div className={cn("flex min-h-screen min-w-0 flex-col", allowed && "lg:pl-64")}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border/70 bg-canvas/80 px-4 backdrop-blur-md md:px-6">
          {allowed && (
            <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-controls="admin-sidebar" className={cn("grid h-11 w-11 place-items-center rounded-md hover:bg-muted lg:hidden", focusRing)}>
              <LuMenu className="h-5 w-5" />
            </button>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-foreground px-2.5 py-1 text-xs font-semibold text-background lg:hidden"><LuShieldCheck className="h-3.5 w-3.5" aria-hidden /> Admin</span>
          <div className="flex-1" />
          <ButtonLink href="/dashboard" variant="ghost" size="sm" className="hidden sm:inline-flex"><LuArrowLeft className="h-4 w-4" aria-hidden /> My workspaces</ButtonLink>
          <ThemeToggle />
          <ProfileMenu />
        </header>
        <main id="main" className="flex-1 px-4 py-5 md:px-6 md:py-6 xl:px-8">
          {isLoading ? null : allowed ? children : (
            <EmptyState title="We couldn’t find that page" body="It may have moved, or you don’t have access." action={<ButtonLink href="/dashboard">Go to my workspaces</ButtonLink>} />
          )}
        </main>
      </div>
    </div>
  );
}

function AdminSidebar({ open, onClose, me }: { open: boolean; onClose: () => void; me: Me }) {
  const pathname = usePathname();
  // Open tickets as a badge, so new questions are visible from every admin page.
  const { data: tickets } = useApi<Page<TicketSummary>>("/admin/tickets?status=open&limit=1", { refreshInterval: 120_000 });
  return (
    <aside
      id="admin-sidebar"
      className={cn(
        "scrollbar-none fixed inset-y-0 left-0 z-40 flex w-64 transform flex-col overflow-y-auto overscroll-contain border-r border-border bg-card px-3 py-5 transition-transform duration-300 ease-in-out motion-reduce:transition-none lg:translate-x-0",
        open ? "translate-x-0" : "-translate-x-full",
      )}
    >
      <div className="mb-6 flex items-center justify-between px-2">
        <Link href="/admin" onClick={onClose} className={cn("flex items-center gap-2 rounded-md", focusRing)}>
          <Image src="/logo.png" alt="" width={1024} height={1024} className="h-8 w-8" />
          <span className="text-lg font-bold tracking-tight text-foreground">Aby Socials</span>
        </Link>
        <button type="button" onClick={onClose} aria-label="Close menu" className={cn("grid h-11 w-11 place-items-center rounded-md hover:bg-muted lg:hidden", focusRing)}>
          <LuX className="h-5 w-5" />
        </button>
      </div>

      <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-border bg-foreground px-3 py-2.5 text-background shadow-card">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-background/15"><LuShieldCheck className="h-4 w-4" aria-hidden /></span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold">Admin</span>
          <span className="block truncate text-xs opacity-75">{me.user.platformRole === "super_admin" ? "Super admin" : "Admin"} · {me.user.email}</span>
        </span>
      </div>

      <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Platform</p>
      <nav aria-label="Admin" className="flex-1">
        <ul className="flex flex-col gap-0.5">
          {NAV.map(({ href, label, Icon }) => {
            const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
            const badge = href === "/admin/support" && tickets?.total ? tickets.total : null;
            return (
              <li key={href}>
                <Link href={href} onClick={onClose} aria-current={active ? "page" : undefined} className={cn("group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors lg:min-h-10", focusRing, active ? "bg-accent font-semibold text-accent-foreground" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}>
                  <Icon className={cn("h-[18px] w-[18px]", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} aria-hidden />
                  <span className="flex-1">{label}</span>
                  {badge && <span className="rounded-full bg-warning/15 px-2 text-xs font-semibold tabular-nums text-warning">{badge}<span className="sr-only"> open</span></span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <Link href="/dashboard" className={cn("mt-6 flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium text-foreground hover:bg-muted", focusRing)}>
        <LuArrowLeft className="h-4 w-4" aria-hidden /> Back to my workspaces
      </Link>
    </aside>
  );
}
