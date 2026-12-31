import { NextResponse, type NextRequest } from "next/server";
import { callApiWithSession } from "@/app/lib/server/api";
import {
  GOOGLE_CONFIRM_COOKIE,
  GOOGLE_CONFIRM_COOKIE_OPTIONS,
  GOOGLE_COOKIE,
  GOOGLE_COOKIE_OPTIONS,
  redirectWithNotice,
  safeNext,
  type GoogleCookie,
} from "@/app/lib/server/google-login";
import { apiMessage } from "@/app/lib/server/oauth";
import { API_URL, setSessionCookies, type TokenPair } from "@/app/lib/server/session";

// Google sends people back here (GOOGLE_LOGIN_REDIRECT_URI) with a code, or an error.
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const saved = readCookie(request);
  if (!saved || saved.state !== query.get("state")) {
    // Stale, replayed or started in another browser: never act on it.
    return finish(
      redirectWithNotice(request, saved?.link ? "/me" : "/signin", {
        message: "We couldn’t match that Google sign-in to this browser, so nothing changed. Try again.",
        tone: "error",
      }),
    );
  }

  const failBack = saved.link ? "/me" : `/signin${saved.next !== "/dashboard" ? `?next=${encodeURIComponent(saved.next)}` : ""}`;
  const fail = (message: string, renewed: TokenPair | null = null) =>
    finish(redirectWithNotice(request, failBack, { message, tone: "error" }, renewed));

  const code = query.get("code");
  if (!code) {
    return fail(
      query.get("error") === "access_denied"
        ? "You didn’t finish signing in with Google, so nothing changed."
        : "Google didn’t finish the sign-in, so nothing changed. Try again.",
    );
  }
  const iss = query.get("iss");
  const body = JSON.stringify({ code, state: saved.state, transaction: saved.transaction, ...(iss && { iss }) });

  if (saved.link) {
    const { upstream, renewed, signedOut } = await callApiWithSession(request, "me/google", { method: "POST", body });
    if (signedOut) return finish(NextResponse.redirect(new URL("/signin?next=/me", request.url), 303));
    if (!upstream?.ok) return fail(await apiMessage(upstream, "We couldn’t add Google to your account. Try again."), renewed);
    return finish(
      redirectWithNotice(request, "/me", { message: "Google added. You can log in with Google or your password.", tone: "success" }, renewed),
    );
  }

  const upstream = await fetch(`${API_URL}/api/auth/google/callback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    redirect: "error",
    cache: "no-store",
  }).catch(() => null);
  if (upstream?.status === 409) {
    const confirm = await askForPassword(request, upstream.clone(), saved.next);
    if (confirm) return finish(confirm);
  }
  if (!upstream?.ok) return fail(await apiMessage(upstream, "We couldn’t log you in with Google. Try again."));

  const { tokens } = (await upstream.json()) as { tokens: TokenPair };
  const res = NextResponse.redirect(new URL(saved.next, request.url), 303);
  setSessionCookies(res, tokens);
  return finish(res);
}

/** A password account already uses this email: its owner confirms the password once, on /signin/google. */
async function askForPassword(request: NextRequest, upstream: Response, next: string): Promise<NextResponse | null> {
  const data = (await upstream.json().catch(() => null)) as { code?: unknown; ticket?: unknown; email?: unknown } | null;
  if (data?.code !== "GOOGLE_CONFIRM_PASSWORD" || typeof data.ticket !== "string" || typeof data.email !== "string") return null;
  const res = NextResponse.redirect(new URL("/signin/google", request.url), 303);
  res.cookies.set(GOOGLE_CONFIRM_COOKIE, JSON.stringify({ ticket: data.ticket, email: data.email, next }), GOOGLE_CONFIRM_COOKIE_OPTIONS);
  return res;
}

function readCookie(request: NextRequest): GoogleCookie | null {
  try {
    const v = JSON.parse(request.cookies.get(GOOGLE_COOKIE)?.value ?? "") as Partial<GoogleCookie>;
    return typeof v.state === "string" && typeof v.transaction === "string" && typeof v.link === "boolean"
      ? { state: v.state, transaction: v.transaction, link: v.link, next: safeNext(v.next ?? null, v.link ? "/me" : "/dashboard") }
      : null;
  } catch {
    return null;
  }
}

/** The transaction is single use. */
function finish(res: NextResponse): NextResponse {
  res.cookies.set(GOOGLE_COOKIE, "", { ...GOOGLE_COOKIE_OPTIONS, maxAge: 0 });
  return res;
}
