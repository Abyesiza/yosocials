"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { LuArrowLeft, LuBuilding2, LuChartColumn, LuLifeBuoy, LuShieldCheck, LuUsers } from "react-icons/lu";
import { ProfileMenu } from "@/app/components/profile-menu";
import { ButtonLink, cn, EmptyState, focusRing } from "@/app/components/ui";
import { useApi } from "@/app/lib/api/client";
import type { Me } from "@/app/lib/api/types";

const NAV = [
  { href: "/admin", label: "Overview", Icon: LuChartColumn },
  { href: "/admin/users", label: "People", Icon: LuUsers },
  { href: "/admin/workspaces", label: "Workspaces", Icon: LuBuilding2 },
  { href: "/admin/support", label: "Support", Icon: LuLifeBuoy },
];

export const isAdmin = (me: Me | undefined) => me?.user.platformRole === "admin" || me?.user.platformRole === "super_admin";

/** The admin area: its own navigation, shown only to Aby Socials admins (the API checks too). */
export function AdminShell({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useApi<Me>("/me");
  const pathname = usePathname();
  const allowed = isAdmin(me);
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-card/90 px-4 backdrop-blur-md md:px-6">
        <Link href="/admin" className={cn("flex items-center gap-2 rounded-md", focusRing)}>
          <Image src="/logo.png" alt="" width={1024} height={1024} className="h-7 w-7" />
          <span className="font-bold tracking-tight text-foreground">Aby Socials</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background"><LuShieldCheck className="h-3 w-3" aria-hidden /> Admin</span>
        </Link>
        <nav aria-label="Admin" className="ml-4 hidden items-center gap-1 md:flex">
          {allowed && NAV.map(({ href, label, Icon }) => {
            const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors", focusRing, active ? "bg-accent font-semibold text-accent-foreground" : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground")}>
                <Icon className="h-4 w-4" aria-hidden /> {label}
              </Link>
            );
          })}
        </nav>
        <div className="flex-1" />
        <ButtonLink href="/dashboard" variant="ghost" size="sm" className="hidden sm:inline-flex"><LuArrowLeft className="h-4 w-4" aria-hidden /> My workspaces</ButtonLink>
        <ProfileMenu />
      </header>
      {allowed && (
        <nav aria-label="Admin" className="flex gap-1 overflow-x-auto border-b border-border bg-card px-3 py-2 md:hidden">
          {NAV.map(({ href, label }) => {
            const active = href === "/admin" ? pathname === href : pathname.startsWith(href);
            return <Link key={href} href={href} className={cn("whitespace-nowrap rounded-lg px-3 py-2 text-sm", active ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground")}>{label}</Link>;
          })}
        </nav>
      )}
      <main id="main" className="flex-1 px-4 py-6 md:px-6 xl:px-8">
        {isLoading ? null : allowed ? children : (
          <EmptyState title="We couldn’t find that page" body="It may have moved, or you don’t have access." action={<ButtonLink href="/dashboard">Go to my workspaces</ButtonLink>} />
        )}
      </main>
    </div>
  );
}
