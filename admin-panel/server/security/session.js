import { generateToken, sha256Hex } from "./crypto.js";

export const COOKIE_NAME = "hl_admin_session";
const PRE_2FA_TTL_MS = 10 * 60 * 1000;       // 10 minutes
const FULL_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export function getClientIp(c) {
  const fwd = c.req.header("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return c.req.header("x-real-ip") || "127.0.0.1";
}

export function getUserAgent(c) {
  return (c.req.header("user-agent") || "").slice(0, 300);
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function buildSessionCookie(rawToken, { maxAgeSeconds, secure = true }) {
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (secure) attrs.push("Secure");
  return attrs.join("; ");
}

export function clearSessionCookie(secure = true) {
  return buildSessionCookie("", { maxAgeSeconds: 0, secure });
}

export async function createAdminSession(
  sql,
  { adminId, twoFactorVerified = false, ipAddress = null, userAgent = null },
) {
  const rawToken = generateToken(32);
  const tokenHash = sha256Hex(rawToken);
  const ttlMs = twoFactorVerified ? FULL_SESSION_TTL_MS : PRE_2FA_TTL_MS;
  const expiresAt = new Date(Date.now() + ttlMs);

  const [session] = await sql(
    `INSERT INTO admin_sessions (
       admin_id, token_hash, two_factor_verified, two_factor_verified_at,
       ip_address, user_agent, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, admin_id, two_factor_verified, expires_at`,
    [
      adminId,
      tokenHash,
      twoFactorVerified,
      twoFactorVerified ? new Date() : null,
      ipAddress,
      userAgent,
      expiresAt,
    ],
  );
  return { rawToken, session, maxAgeSeconds: Math.floor(ttlMs / 1000) };
}

export async function revokeSessionById(sql, sessionId) {
  await sql(`UPDATE admin_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`, [
    sessionId,
  ]);
}

export async function revokeAllAdminSessions(sql, adminId) {
  await sql(`UPDATE admin_sessions SET revoked_at = NOW() WHERE admin_id = $1 AND revoked_at IS NULL`, [
    adminId,
  ]);
}

/**
 * Rate-limiter backed by `admin_auth_rate_limits`.
 */
export async function checkRateLimit(sql, scope, identifier, { maxAttempts, windowMinutes }) {
  const rows = await sql(
    `SELECT attempts, window_start_at, locked_until FROM admin_auth_rate_limits
     WHERE scope = $1 AND identifier = $2 LIMIT 1`,
    [scope, identifier],
  );
  if (!rows.length) return { allowed: true, retryAfterSeconds: 0 };
  const row = rows[0];
  const now = Date.now();
  if (row.locked_until && new Date(row.locked_until).getTime() > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((new Date(row.locked_until).getTime() - now) / 1000),
    };
  }
  const windowAgeMs = now - new Date(row.window_start_at).getTime();
  if (windowAgeMs > windowMinutes * 60 * 1000) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (row.attempts >= maxAttempts) {
    const retryAfter = Math.ceil((windowMinutes * 60 * 1000 - windowAgeMs) / 1000);
    return { allowed: false, retryAfterSeconds: Math.max(1, retryAfter) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordRateLimitFailure(
  sql,
  scope,
  identifier,
  { maxAttempts, windowMinutes, lockMinutes = 15 },
) {
  const rows = await sql(
    `SELECT id, attempts, window_start_at FROM admin_auth_rate_limits
     WHERE scope = $1 AND identifier = $2 LIMIT 1`,
    [scope, identifier],
  );
  const now = new Date();
  if (!rows.length) {
    const locked = maxAttempts <= 1 ? new Date(now.getTime() + lockMinutes * 60 * 1000) : null;
    await sql(
      `INSERT INTO admin_auth_rate_limits (scope, identifier, attempts, window_start_at, locked_until, updated_at)
       VALUES ($1, $2, 1, $3, $4, $3)`,
      [scope, identifier, now, locked],
    );
    return { attempts: 1, lockedUntil: locked };
  }

  const row = rows[0];
  const expired = now.getTime() - new Date(row.window_start_at).getTime() > windowMinutes * 60 * 1000;
  const nextAttempts = expired ? 1 : row.attempts + 1;
  const nextWindowStart = expired ? now : row.window_start_at;
  const lockedUntil =
    nextAttempts >= maxAttempts ? new Date(now.getTime() + lockMinutes * 60 * 1000) : null;

  await sql(
    `UPDATE admin_auth_rate_limits
     SET attempts = $1, window_start_at = $2, locked_until = $3, updated_at = $4
     WHERE id = $5`,
    [nextAttempts, nextWindowStart, lockedUntil, now, row.id],
  );
  return { attempts: nextAttempts, lockedUntil };
}

export async function clearRateLimit(sql, scope, identifier) {
  await sql(`DELETE FROM admin_auth_rate_limits WHERE scope = $1 AND identifier = $2`, [
    scope,
    identifier,
  ]);
}

/**
 * Security headers applied to every response.
 */
export function securityHeadersMiddleware() {
  return async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    if (c.req.path.startsWith("/api/")) {
      c.header("Cache-Control", "no-store, no-cache, must-revalidate, private");
      c.header("Pragma", "no-cache");
    }
  };
}

/**
 * CSRF protection for all mutating /api/* requests.
 */
export function csrfMiddleware(allowedOrigin) {
  const expectedOrigin = allowedOrigin ? new URL(allowedOrigin).origin : null;
  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (!c.req.path.startsWith("/api/") || ["GET", "HEAD", "OPTIONS"].includes(method)) {
      return next();
    }

    const origin = c.req.header("origin");
    const referer = c.req.header("referer");
    const host = c.req.header("x-forwarded-host") || c.req.header("host");
    const proto = c.req.header("x-forwarded-proto") || "https";
    const allowedOrigins = new Set();
    if (expectedOrigin) allowedOrigins.add(expectedOrigin);
    if (host) allowedOrigins.add(`${proto}://${host}`);

    if (origin && allowedOrigins.size > 0 && !allowedOrigins.has(origin)) {
      return c.json({ error: "CSRF_REJECTED", message: "Origin mismatch." }, 403);
    }
    if (!origin && referer && allowedOrigins.size > 0) {
      try {
        if (!allowedOrigins.has(new URL(referer).origin)) {
          return c.json({ error: "CSRF_REJECTED", message: "Referer mismatch." }, 403);
        }
      } catch {
        return c.json({ error: "CSRF_REJECTED", message: "Invalid referer." }, 403);
      }
    }

    if (c.req.header("x-admin-requested-with") !== "1") {
      return c.json({ error: "CSRF_REJECTED", message: "Missing X-Admin-Requested-With header." }, 403);
    }

    return next();
  };
}

/**
 * Resolves the active admin session from `hl_admin_session` cookie.
 * Never trusts public mobile Auth.js JWTs or request headers.
 */
export async function resolveAdminSession(sql, c) {
  const cookies = parseCookies(c.req.header("cookie"));
  const rawToken = cookies[COOKIE_NAME];
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const rows = await sql(
    `SELECT
       s.id AS session_id, s.two_factor_verified, s.expires_at, s.revoked_at,
       a.id, a.email, a.full_name, a.role, a.status, a.totp_enabled, a.locked_until, a.last_login_at
     FROM admin_sessions s
     JOIN admin_accounts a ON a.id = s.admin_id
     WHERE s.token_hash = $1
     LIMIT 1`,
    [tokenHash],
  );
  if (!rows.length) return null;

  const row = rows[0];
  if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
    return null;
  }

  await sql(`UPDATE admin_sessions SET last_seen_at = NOW() WHERE id = $1`, [row.session_id]);

  return {
    sessionId: row.session_id,
    twoFactorVerified: row.two_factor_verified === true,
    expiresAt: row.expires_at,
    admin: {
      id: row.id,
      email: row.email,
      full_name: row.full_name,
      role: row.role,
      status: row.status,
      totp_enabled: row.totp_enabled === true,
      locked_until: row.locked_until,
      last_login_at: row.last_login_at,
    },
  };
}

/**
 * Guard middleware enforcing authentication, active status, mandatory 2FA, and role RBAC.
 */
export function requireAdmin(sql, { allowPre2FA = false, ownerOnly = false } = {}) {
  return async (c, next) => {
    const resolved = await resolveAdminSession(sql, c);
    if (!resolved) {
      return c.json({ error: "UNAUTHENTICATED", message: "Authentication required." }, 401);
    }

    const { admin, twoFactorVerified } = resolved;
    if (admin.status !== "active") {
      return c.json({ error: "ACCOUNT_DISABLED", message: "Admin account is disabled." }, 403);
    }
    if (admin.locked_until && new Date(admin.locked_until).getTime() > Date.now()) {
      return c.json({ error: "ACCOUNT_LOCKED", message: "Account is temporarily locked." }, 429);
    }

    if (!allowPre2FA && (!twoFactorVerified || !admin.totp_enabled)) {
      return c.json(
        { error: "TWO_FACTOR_REQUIRED", message: "Mandatory 2FA verification is required." },
        403,
      );
    }

    if (ownerOnly && admin.role !== "owner") {
      return c.json(
        { error: "OWNER_REQUIRED", message: "Owner role permissions are required for this action." },
        403,
      );
    }

    c.set("adminSession", resolved);
    c.set("admin", admin);
    return next();
  };
}
