/** A one-time message from a server redirect (e.g. back from Google). Readable by the page, never by other sites. */
export const NOTICE_COOKIE = "ys_notice";

export interface Notice {
  message: string;
  tone: "error" | "success";
}

/** Reads the notice once and deletes it, so a reload doesn't show it again. */
export function takeNotice(): Notice | null {
  if (typeof document === "undefined") return null;
  const raw = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${NOTICE_COOKIE}=`))
    ?.slice(NOTICE_COOKIE.length + 1);
  if (!raw) return null;
  document.cookie = `${NOTICE_COOKIE}=; path=/; max-age=0; samesite=lax`;
  try {
    const value = JSON.parse(decodeURIComponent(raw)) as Partial<Notice>;
    return typeof value.message === "string" && (value.tone === "error" || value.tone === "success")
      ? { message: value.message.slice(0, 300), tone: value.tone }
      : null;
  } catch {
    return null;
  }
}
