import { NextResponse, type NextRequest } from "next/server";
import {
  API_URL,
  clearSessionCookies,
  isSameOrigin,
  REFRESH_COOKIE,
  setSessionCookies,
  type TokenPair,
} from "@/app/lib/server/session";
import { GOOGLE_CONFIRM_COOKIE, GOOGLE_CONFIRM_COOKIE_OPTIONS, readGoogleConfirm } from "@/app/lib/server/google-login";

// Tokens from the API go into httpOnly cookies and never reach the browser.

type Context = { params: Promise<{ action: string }> };

const PASSTHROUGH = new Map([
  ["signin", "/api/auth/signin"],
  ["signup", "/api/auth/signup"],
]);

export async function POST(request: NextRequest, { params }: Context) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ message: "We couldn’t check where this request came from. Reload the page and try again." }, { status: 403 });
  }
  const { action } = await params;

  if (action === "signout") return signOut(request);
  if (action === "google-confirm") return confirmGoogle(request);

  const path = PASSTHROUGH.get(action);
  if (!path) return NextResponse.json({ message: "We couldn’t find that page." }, { status: 404 });

  let upstream: Response;
  try {
    upstream = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: await request.text(),
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { message: "We couldn’t reach our server. Try again in a moment." },
      { status: 502 },
    );
  }

  const data = (await upstream.json().catch(() => ({}))) as {
    tokens?: TokenPair;
  } & Record<string, unknown>;
  if (!upstream.ok || !data.tokens) {
    return NextResponse.json(data, { status: upstream.status });
  }

  const { tokens, ...rest } = data;
  const res = NextResponse.json(rest, { status: upstream.status });
  setSessionCookies(res, tokens);
  return res;
}

/** Sends the password with the sealed Google account from the cookie, so the browser never sees the ticket. */
async function confirmGoogle(request: NextRequest) {
  const saved = readGoogleConfirm(request.cookies.get(GOOGLE_CONFIRM_COOKIE)?.value);
  if (!saved) {
    return NextResponse.json({ message: "This step took too long. Choose Continue with Google again." }, { status: 400 });
  }
  const { password } = (await request.json().catch(() => ({}))) as { password?: unknown };
  const upstream = await fetch(`${API_URL}/api/auth/google/confirm`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ticket: saved.ticket, password }),
    redirect: "error",
    cache: "no-store",
  }).catch(() => null);
  if (!upstream) {
    return NextResponse.json({ message: "We couldn’t reach our server. Try again in a moment." }, { status: 502 });
  }
  const data = (await upstream.json().catch(() => ({}))) as { tokens?: TokenPair } & Record<string, unknown>;
  // A wrong password can be retried; anything else needs a fresh start with Google.
  if (upstream.status === 401 || upstream.status === 429) return NextResponse.json(data, { status: upstream.status });
  const res = upstream.ok && data.tokens
    ? NextResponse.json({ next: saved.next })
    : NextResponse.json(data, { status: upstream.ok ? 502 : upstream.status });
  if (upstream.ok && data.tokens) setSessionCookies(res, data.tokens);
  res.cookies.set(GOOGLE_CONFIRM_COOKIE, "", { ...GOOGLE_CONFIRM_COOKIE_OPTIONS, maxAge: 0 });
  return res;
}

async function signOut(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (refreshToken) {
    await fetch(`${API_URL}/api/auth/signout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      redirect: "error",
      cache: "no-store",
    }).catch(() => undefined);
  }
  const res = new NextResponse(null, { status: 204 });
  clearSessionCookies(res);
  return res;
}
