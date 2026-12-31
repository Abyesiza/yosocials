import { after, NextResponse, type NextRequest } from "next/server";
import { API_URL, REFRESH_COOKIE, isSameOrigin } from "@/app/lib/server/session";

// Page views from our own pages. The API hashes IP + browser with a daily salt; nothing is stored about the person.
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new NextResponse(null, { status: 403 });
  const body = await request.text();
  if (body.length > 4000) return new NextResponse(null, { status: 413 });
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-visitor-ip": request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "",
    "x-visitor-ua": request.headers.get("user-agent") ?? "",
    "x-visitor-country": request.headers.get("x-vercel-ip-country") ?? "",
    "x-visitor-host": request.nextUrl.host,
    "x-visitor-signed-in": request.cookies.has(REFRESH_COOKIE) ? "1" : "0",
  };
  if (process.env.VISITS_INGEST_KEY) headers["x-visit-key"] = process.env.VISITS_INGEST_KEY;
  // After the response: a slow API never delays the page.
  after(() => fetch(`${API_URL}/api/visits`, { method: "POST", headers, body }).catch(() => undefined));
  return new NextResponse(null, { status: 204 });
}
