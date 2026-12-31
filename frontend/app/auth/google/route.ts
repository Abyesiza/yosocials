import { NextResponse, type NextRequest } from "next/server";
import { callApiWithSession } from "@/app/lib/server/api";
import {
  GOOGLE_COOKIE,
  GOOGLE_COOKIE_OPTIONS,
  redirectWithNotice,
  safeNext,
  type GoogleCookie,
} from "@/app/lib/server/google-login";
import { apiMessage } from "@/app/lib/server/oauth";
import { API_URL, setSessionCookies, type TokenPair } from "@/app/lib/server/session";

// `/auth/google?next=…` logs in; `/auth/google?link=1` adds Google to the logged-in account.
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const link = query.get("link") === "1";
  const next = safeNext(query.get("next"), link ? "/me" : "/dashboard");
  const back = link ? "/me" : `/signin${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`;

  let upstream: Response | null;
  let renewed: TokenPair | null = null;
  if (link) {
    const call = await callApiWithSession(request, "me/google/start", { method: "POST" });
    if (call.signedOut) return NextResponse.redirect(new URL("/signin?next=/me", request.url), 303);
    ({ upstream, renewed } = call);
  } else {
    upstream = await fetch(`${API_URL}/api/auth/google/start`, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
    }).catch(() => null);
  }
  if (!upstream?.ok) {
    const message = await apiMessage(upstream, "We couldn’t open Google. Try again in a moment.");
    return redirectWithNotice(request, back, { message, tone: "error" }, renewed);
  }

  const { url, state, transaction } = (await upstream.json()) as { url: string; state: string; transaction: string };
  const res = NextResponse.redirect(url, 303);
  const cookie: GoogleCookie = { state, transaction, next, link };
  res.cookies.set(GOOGLE_COOKIE, JSON.stringify(cookie), GOOGLE_COOKIE_OPTIONS);
  if (renewed) setSessionCookies(res, renewed);
  return res;
}
