"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";

const HEADER_GAP = 80;
const BOTTOM_GAP = 16;

/**
 * A side column that moves with the page (no scroll of its own) and pins once it fits:
 * short columns pin under the header; tall ones scroll until their end is on screen, then pin there.
 */
export function StickyColumn({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => el.style.setProperty("--sticky-top", `${Math.min(HEADER_GAP, window.innerHeight - el.offsetHeight - BOTTOM_GAP)}px`);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, []);

  return (
    <aside ref={ref} aria-label={label} className={cn("xl:sticky xl:top-(--sticky-top) xl:self-start", className)}>
      {children}
    </aside>
  );
}

/** An action bar that rides the bottom of the screen and lifts with a shadow only while it covers content. */
export function StickyBar({ children, className }: { children: ReactNode; className?: string }) {
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting && entry.boundingClientRect.top > 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div
        className={cn(
          "sticky bottom-3 z-10 rounded-2xl border border-border bg-card/95 backdrop-blur-md transition-[box-shadow,transform] duration-300 ease-out motion-reduce:transition-none",
          stuck ? "-translate-y-0.5 shadow-elevated" : "shadow-card",
          className,
        )}
      >
        {children}
      </div>
      <div ref={sentinel} aria-hidden className="h-px" />
    </>
  );
}
