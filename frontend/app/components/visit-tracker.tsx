"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** Counts a page view on each navigation. Skipped when the browser asks not to be tracked. */
export function VisitTracker() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.doNotTrack === "1" || nav.globalPrivacyControl) return;
    const body = JSON.stringify({ path: pathname, ...(first.current && document.referrer && { referrer: document.referrer }) });
    first.current = false;
    const blob = new Blob([body], { type: "application/json" });
    if (!navigator.sendBeacon?.("/api/visit", blob)) {
      void fetch("/api/visit", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => undefined);
    }
  }, [pathname]);
  return null;
}
