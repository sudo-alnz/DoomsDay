import { NextResponse } from "next/server";
import { adminCookieOptions, ADMIN_SESSION_COOKIE, createAdminSession, isAdminAuthConfigured, verifyAdminCredentials } from "../../../../lib/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const failures = new Map<string, { count: number; resetAt: number }>();

function clientKey(request: Request): string {
  return request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin === new URL(request.url).origin;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Request origin rejected." }, { status: 403 });
  if (!isAdminAuthConfigured()) return NextResponse.json({ error: "Organizer login is not configured on this server." }, { status: 503 });
  const key = clientKey(request);
  const now = Date.now();
  for (const [ip, value] of failures) if (value.resetAt <= now) failures.delete(ip);
  const attempt = failures.get(key);
  if (attempt && attempt.resetAt > now && attempt.count >= 8) return NextResponse.json({ error: "Too many login attempts. Try again in 15 minutes." }, { status: 429 });

  let body: { username?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (username.length > 200 || password.length > 1024) return NextResponse.json({ error: "Username or password is incorrect." }, { status: 401 });
  if (!verifyAdminCredentials(username, password)) {
    const current = attempt && attempt.resetAt > now ? attempt : { count: 0, resetAt: now + 15 * 60 * 1000 };
    failures.set(key, { ...current, count: current.count + 1 });
    return NextResponse.json({ error: "Username or password is incorrect." }, { status: 401 });
  }
  failures.delete(key);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, createAdminSession(username), adminCookieOptions());
  return response;
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Request origin rejected." }, { status: 403 });
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_SESSION_COOKIE, "", { ...adminCookieOptions(), maxAge: 0 });
  return response;
}
