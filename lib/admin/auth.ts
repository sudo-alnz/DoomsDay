import "server-only";
import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const ADMIN_SESSION_COOKIE = "doomsday_admin_session";
const SESSION_LIFETIME_SECONDS = 8 * 60 * 60;

export type AdminAuthConfig = {
  username: string;
  passwordSalt: string;
  passwordHash: string;
  sessionSecret: string;
};

function readConfig(): AdminAuthConfig | null {
  const { DOOMSDAY_ADMIN_USERNAME, DOOMSDAY_ADMIN_PASSWORD_SALT, DOOMSDAY_ADMIN_PASSWORD_HASH, DOOMSDAY_ADMIN_SESSION_SECRET } = process.env;
  if (!DOOMSDAY_ADMIN_USERNAME || !DOOMSDAY_ADMIN_PASSWORD_SALT || !DOOMSDAY_ADMIN_PASSWORD_HASH || !DOOMSDAY_ADMIN_SESSION_SECRET) return null;
  return { username: DOOMSDAY_ADMIN_USERNAME, passwordSalt: DOOMSDAY_ADMIN_PASSWORD_SALT, passwordHash: DOOMSDAY_ADMIN_PASSWORD_HASH, sessionSecret: DOOMSDAY_ADMIN_SESSION_SECRET };
}

export function isAdminAuthConfigured(): boolean { return readConfig() !== null; }

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyAdminCredentials(username: string, password: string, config = readConfig()): boolean {
  if (!config) return false;
  if (!safeEqual(username, config.username)) return false;
  if (!/^[a-f0-9]{32,128}$/i.test(config.passwordSalt) || !/^[a-f0-9]{64,256}$/i.test(config.passwordHash)) return false;
  const expected = Buffer.from(config.passwordHash, "hex");
  const actual = scryptSync(password, Buffer.from(config.passwordSalt, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createAdminSession(username: string, nowSeconds = Math.floor(Date.now() / 1000), config = readConfig()): string {
  if (!config) throw new Error("Admin authentication is not configured on the server.");
  const payload = Buffer.from(JSON.stringify({ sub: username, exp: nowSeconds + SESSION_LIFETIME_SECONDS })).toString("base64url");
  return `${payload}.${sign(payload, config.sessionSecret)}`;
}

export function verifyAdminSession(token: string | undefined, nowSeconds = Math.floor(Date.now() / 1000), config = readConfig()): boolean {
  if (!token || !config) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return false;
  if (!safeEqual(signature, sign(payload, config.sessionSecret))) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown; exp?: unknown };
    return decoded.sub === config.username && typeof decoded.exp === "number" && decoded.exp > nowSeconds;
  } catch { return false; }
}

export async function hasAdminSession(): Promise<boolean> {
  const cookieStore = await cookies();
  return verifyAdminSession(cookieStore.get(ADMIN_SESSION_COOKIE)?.value);
}

export function adminCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, path: "/", maxAge: SESSION_LIFETIME_SECONDS };
}

export function getAdminUsername(): string {
  return readConfig()?.username ?? "Organizer";
}
