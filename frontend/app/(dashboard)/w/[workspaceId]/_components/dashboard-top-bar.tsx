"use client";

import Image from "next/image";
import { LuMenu, LuPlus } from "react-icons/lu";
import { ProfileMenu } from "@/app/components/profile-menu";
import { ThemeToggle } from "@/app/components/theme-toggle";
import { ButtonLink, cn, focusRing } from "@/app/components/ui";
import { toggleSidebar } from "./nav";
import { useWorkspace } from "./workspace-context";

export function DashboardTopBar() {
  const { href, can } = useWorkspace();
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border/70 bg-canvas/80 px-4 backdrop-blur-md md:px-6 xl:px-8">
      <button
        type="button"
        onClick={toggleSidebar}
        aria-label="Open menu"
        aria-controls="dashboard-sidebar"
        className={cn("flex h-11 w-11 items-center justify-center rounded-md hover:bg-muted lg:hidden", focusRing)}
      >
        <LuMenu className="h-5 w-5" />
      </button>
      <Image src="/logo.png" alt="Aby Socials" width={1024} height={1024} className="h-7 w-7 lg:hidden" />
      <div className="flex-1" />
      {can("editor") && (
        <ButtonLink href={href("/create")} size="sm">
          <LuPlus className="h-4 w-4" aria-hidden /> Create post
        </ButtonLink>
      )}
      <ThemeToggle />
      <ProfileMenu />
    </header>
  );
}
