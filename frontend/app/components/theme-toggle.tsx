"use client";

import { useEffect, useState } from "react";
import { LuMoon, LuSun } from "react-icons/lu";
import { isDark, readTheme, setTheme, THEME_CHANGED } from "../lib/theme";
import { cn, focusRing } from "./ui/cn";

/**
 * One tap between light and dark. Until someone taps, the app follows the
 * device's setting (and keeps following it as it changes).
 */
export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    const sync = () => setDark(isDark());
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => {
      if (readTheme() === "system") setTheme("system");
    };
    sync();
    window.addEventListener(THEME_CHANGED, sync);
    media.addEventListener("change", onSystem);
    return () => {
      window.removeEventListener(THEME_CHANGED, sync);
      media.removeEventListener("change", onSystem);
    };
  }, []);

  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button
      type="button"
      onClick={() => setTheme(isDark() ? "light" : "dark")}
      aria-label={label}
      title={label}
      className={cn("relative grid h-11 w-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground", focusRing, className)}
    >
      {/* Both icons render until we know the theme, so the server and browser agree. */}
      <LuSun className={cn("absolute h-[18px] w-[18px] transition-all duration-300 motion-reduce:transition-none", dark === false ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0")} aria-hidden />
      <LuMoon className={cn("absolute h-[18px] w-[18px] transition-all duration-300 motion-reduce:transition-none", dark ? "rotate-0 scale-100 opacity-100" : "rotate-90 scale-0 opacity-0")} aria-hidden />
    </button>
  );
}
