/**
 * Admin session for single-tenant contractor dashboard.
 *
 * Security model
 * ──────────────
 * A session cookie is only issued after the caller presents the correct admin
 * password via POST /api/auth/login. In development, DASHBOARD_PASSWORD can
 * override the legacy SESSION_SECRET login so preview access is separate from
 * the key used to sign sessions. SESSION_SECRET always signs session tokens.
 *
 * The cookie is:
 *   – HttpOnly   → inaccessible to embedded JavaScript on third-party sites
 *   – SameSite=Lax → allows the top-level OAuth callback redirect while
 *     preventing third-party subrequests from carrying the dashboard cookie
 *   – Secure in production → only sent over HTTPS
 *   – Signed with SESSION_SECRET via HMAC-SHA256 → cannot be forged without
 *     knowledge of the server-side secret
 *
 * Fails closed: if SESSION_SECRET is not set, every login attempt is rejected
 * and every adminOnly check returns 401. In development, DASHBOARD_PASSWORD
 * is an optional login-only override; production behavior remains unchanged.
 */
import { createHmac, timingSafeEqual, randomBytes } from "crypto";
import type { Request, Response, NextFunction } from "express";

export const COOKIE_NAME = "bai_admin";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getSecret(): string | null {
  return process.env.SESSION_SECRET ?? null;
}

function getLoginPassword(): string | null {
  if (process.env.NODE_ENV === "development" && process.env.DASHBOARD_PASSWORD) {
    return process.env.DASHBOARD_PASSWORD;
  }
  return getSecret();
}

function sign(value: string, secret: string): string {
  const hmac = createHmac("sha256", secret);
  hmac.update(value);
  const sig = hmac.digest("hex").slice(0, 32);
  return `${value}.${sig}`;
}

function verify(signed: string, secret: string): boolean {
  try {
    const dotIdx = signed.lastIndexOf(".");
    if (dotIdx < 1) return false;
    const value = signed.slice(0, dotIdx);
    const expected = sign(value, secret);
    const a = Buffer.from(signed.padEnd(expected.length, " "));
    const b = Buffer.from(expected.padEnd(a.length, " "));
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b) && signed === expected;
  } catch {
    return false;
  }
}

/**
 * Validate the provided password and, if correct, set an admin session cookie.
 * Returns null on incorrect password or missing signing/login configuration.
 */
export function issueSessionIfValid(
  password: string,
  req: Request,
  res: Response
): string | null {
  const secret = getSecret();
  const loginPassword = getLoginPassword();
  if (!secret || !loginPassword) return null;

  // Constant-time comparison against the configured login password.
  try {
    const a = Buffer.from(password);
    const b = Buffer.from(loginPassword);
    if (a.length !== b.length) return null;
    if (!timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  // Issue a nonce-based signed token (so each session is unique)
  const nonce = randomBytes(16).toString("hex");
  const token = sign(`admin:${nonce}`, secret);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: MAX_AGE_MS,
    path: "/api",
  });

  // Expo runs on a different origin from the API, so browser-style cookies
  // are not reliable there. Return a separately scoped, expiring bearer token
  // for the mobile client; the web dashboard simply ignores it.
  return sign(`mobile:${Date.now()}:${randomBytes(16).toString("hex")}`, secret);
}

function hasValidMobileBearer(req: Request, secret: string): boolean {
  const header = req.get("authorization");
  if (!header?.startsWith("Bearer ")) return false;
  const token = header.slice(7).trim();
  if (!token || !verify(token, secret)) return false;

  const dotIdx = token.lastIndexOf(".");
  if (dotIdx < 1) return false;
  const payload = token.slice(0, dotIdx);
  const match = /^mobile:(\d+):[a-f0-9]{32}$/.exec(payload);
  if (!match) return false;

  const issuedAt = Number(match[1]);
  return Number.isFinite(issuedAt) && issuedAt <= Date.now() && Date.now() - issuedAt <= MAX_AGE_MS;
}

/** Check whether the current request carries a valid web cookie or mobile bearer session. */
export function hasValidSession(req: Request): boolean {
  const secret = getSecret();
  if (!secret) return false;

  const cookie = req.cookies?.[COOKIE_NAME] as string | undefined;
  if (cookie && verify(cookie, secret)) return true;

  return hasValidMobileBearer(req, secret);
}

/** Middleware: require a valid admin session cookie; returns 401 otherwise. */
export function adminOnly(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!hasValidSession(req)) {
    res.status(401).json({ error: "Unauthorized — admin session required" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  next();
}
