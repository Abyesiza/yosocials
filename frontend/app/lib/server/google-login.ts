import "server-only";
import { cacheLife } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { NOTICE_COOKIE } from "@/app/lib/notice";
import { API_URL, setSessionCookies, type TokenPair } from "./session";

/** Holds the Google transaction between leaving for Google and coming back. */
export const GOOGLE_COOKIE = "ys_google";
export const GOOGLE_COOKIE_OPTIONS = {
  httpOnly: true,
  // Lax still reaches us on Google's top-level redirect back.
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/auth/google",
  maxAge: 10 * 60,
};

export interface GoogleCookie {
  state: string;
  transaction: string;
  next: string;
  /** Adding Google to the logged-in account, rather than logging in. */
  link: boolean;
}

/** Holds the sealed Google account while its owner confirms the password of the account using that email. */
export const GOOGLE_CONFIRM_COOKIE = "ys_google_confirm";
export const GOOGLE_CONFIRM_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 10 * 60,
};

export interface GoogleConfirmCookie {
  ticket: string;
  email: string;
  next: string;
}

export function readGoogleConfirm(value: string | undefined): GoogleConfirmCookie | null {
  try {
    const v = JSON.parse(value ?? "") as Partial<GoogleConfirmCookie>;
    return typeof v.ticket === "string" && typeof v.email === "string"
      ? { ticket: v.ticket, email: v.email, next: safeNext(v.next ?? null, "/dashboard") }
      : null;
  } catch {
    return null;
  }
}

// Only follow same-site relative paths, so ?next= can't send people elsewhere.
export const safeNext = (next: string | null, fallback: string) =>
  next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;

/** Whether the API has Continue with Google set up. */
export async function googleLoginEnabled(): Promise<boolean> {
  "use cache";
  cacheLife("minutes");
  try {
    const res = await fetch(`${API_URL}/api/auth/options`, { signal: AbortSignal.timeout(3000) });
    return res.ok && ((await res.json()) as { google?: unknown }).google === true;
  } catch {
    return false;
  }
}

/**
 * Redirects within the app with a one-line message for the next page. The
 * message rides in a short-lived cookie, not the URL, so nobody can craft a
 * link that shows their own text on our pages.
 */
export function redirectWithNotice(
  request: NextRequest,
  path: string,
  notice: { message: string; tone: "error" | "success" } | null,
  renewed: TokenPair | null = null,
): NextResponse {
  const res = NextResponse.redirect(new URL(path, request.url), 303);
  if (notice) {
    res.cookies.set(NOTICE_COOKIE, JSON.stringify(notice), {
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60,
    });
  }
  if (renewed) setSessionCookies(res, renewed);
  return res;
}
