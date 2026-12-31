"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LuSparkles, LuX } from "react-icons/lu";
import { cn, focusRing } from "@/app/components/ui";
import { isActive, NAV, NAV_GROUPS, TOGGLE_SIDEBAR } from "./nav";
import { useWorkspace } from "./workspace-context";
import { WorkspaceSwitcher } from "./workspace-switcher";

export function DashboardSidebar() {
  const { href, can, loading } = useWorkspace();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const toggle = () => setOpen((o) => !o);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener(TOGGLE_SIDEBAR, toggle);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(TOGGLE_SIDEBAR, toggle);
      window.removeEventListener("keydown", onKey);
    };
  }, [close]);

  // Role-gated items stay hidden until we know the role, so they never flash.
  const items = NAV.filter((item) => !item.role || (!loading && can(item.role)));

  return (
    <>
      {open && (
        <div aria-hidden className="fixed inset-0 z-30 bg-foreground/30 md:hidden" onClick={close} />
      )}
      <aside
        id="dashboard-sidebar"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 transform flex-col overflow-y-auto border-r border-border bg-card px-3 py-5 transition-transform duration-300 ease-in-out motion-reduce:transition-none md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="mb-5 flex items-center justify-between px-2">
          <Link href={href()} onClick={close} className={cn("flex items-center gap-2 rounded-md", focusRing)}>
            <Image src="/logo.png" alt="" width={1024} height={1024} className="h-8 w-8" />
            <span className="text-lg font-bold tracking-tight text-foreground">Aby Socials</span>
          </Link>
          <button
            type="button"
            onClick={close}
            aria-label="Close menu"
            className={cn("flex h-11 w-11 items-center justify-center rounded-md hover:bg-muted md:hidden", focusRing)}
          >
            <LuX className="h-5 w-5" />
          </button>
        </div>

        <WorkspaceSwitcher />

        <nav aria-label="Workspace" className="mt-6 flex flex-1 flex-col gap-5">
          {NAV_GROUPS.map((group) => {
            const links = items.filter((i) => i.group === group);
            if (links.length === 0) return null;
            return (
              <div key={group}>
                <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{group}</p>
                <ul className="flex flex-col gap-0.5">
                  {links.map(({ label, path, Icon }) => {
                    const target = href(path);
                    const active = isActive(pathname, target, path === "");
                    return (
                      <li key={label}>
                        <Link
                          href={target}
                          onClick={close}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors md:min-h-10",
                            focusRing,
                            active
                              ? "bg-accent font-semibold text-accent-foreground"
                              : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                          )}
                        >
                          <Icon className={cn("h-[18px] w-[18px]", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} aria-hidden />
                          {label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {!loading && can("editor") && (
          <Link href={href("/plan")} onClick={close} className={cn("mt-6 block rounded-2xl border border-primary/15 bg-gradient-to-br from-accent to-card p-4 transition-shadow hover:shadow-elevated", focusRing)}>
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-foreground"><LuSparkles className="h-4 w-4" aria-hidden /></span>
            <span className="mt-3 block text-sm font-semibold text-foreground">Plan a week with AI</span>
            <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">Describe your goal and get drafts at the best times. Nothing posts until you approve it.</span>
          </Link>
        )}
      </aside>
    </>
  );
}
