import { Hono } from "hono";
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  sha256Hex,
  validatePasswordPolicy,
  verifyPassword,
} from "../security/crypto.js";
import {
  buildOtpAuthUri,
  buildQrDataUrl,
  generateTotpSecret,
  verifyTotpCode,
} from "../security/totp.js";
import {
  buildSessionCookie,
  checkRateLimit,
  clearRateLimit,
  clearSessionCookie,
  createAdminSession,
  getClientIp,
  getUserAgent,
  recordRateLimitFailure,
  requireAdmin,
  resolveAdminSession,
  revokeAllAdminSessions,
  revokeSessionById,
} from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";

export function createAuthRoutes({ sql, encryptionKey, secureCookie = true }) {
  const app = new Hono();

  // GET /api/auth/me — returns current auth + 2FA state (never returns secrets/hashes)
  app.get("/me", async (c) => {
    const resolved = await resolveAdminSession(sql, c);
    if (!resolved) {
      return c.json({ authenticated: false }, 401);
    }
    const { admin, twoFactorVerified } = resolved;
    return c.json({
      authenticated: true,
      twoFactorVerified,
      requiresTotpSetup: !admin.totp_enabled,
      requiresTotpVerify: admin.totp_enabled && !twoFactorVerified,
      admin: {
        id: admin.id,
        email: admin.email,
        full_name: admin.full_name,
        role: admin.role,
        totp_enabled: admin.totp_enabled,
        last_login_at: admin.last_login_at,
      },
    });
  });

  // POST /api/auth/login — Step 1 password check (issues pre-2FA session only)
  app.post("/login", async (c) => {
    const ip = getClientIp(c);
    const ua = getUserAgent(c);

    const ipLimit = await checkRateLimit(sql, "login_ip", ip, {
      maxAttempts: 20,
      windowMinutes: 15,
    });
    if (!ipLimit.allowed) {
      return c.json(
        {
          error: "RATE_LIMITED",
          message: "Too many sign-in attempts. Please wait and try again.",
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        },
        429,
      );
    }

    const body = await c.req.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) {
      return c.json({ error: "INVALID_INPUT", message: "Email and password are required." }, 400);
    }

    const rows = await sql(
      `SELECT id, email, full_name, role, status, password_hash, totp_enabled,
              failed_password_attempts, locked_until
       FROM admin_accounts
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [email],
    );
    const account = rows[0] || null;

    if (account?.locked_until && new Date(account.locked_until).getTime() > Date.now()) {
      const retryAfterSeconds = Math.ceil(
        (new Date(account.locked_until).getTime() - Date.now()) / 1000,
      );
      return c.json(
        {
          error: "ACCOUNT_LOCKED",
          message: "Too many failed attempts. Account is temporarily locked.",
          retryAfterSeconds,
        },
        429,
      );
    }

    // Always run scrypt verify to prevent timing-based account enumeration
    const passwordOk = await verifyPassword(password, account?.password_hash || null);
    if (!account || !passwordOk || account.status !== "active") {
      await recordRateLimitFailure(sql, "login_ip", ip, {
        maxAttempts: 20,
        windowMinutes: 15,
        lockMinutes: 15,
      });

      if (account) {
        const nextFails = (account.failed_password_attempts || 0) + 1;
        const lockMins = nextFails >= 10 ? 60 : nextFails >= 5 ? 15 : 0;
        const lockedUntil = lockMins ? new Date(Date.now() + lockMins * 60 * 1000) : null;
        await sql(
          `UPDATE admin_accounts
           SET failed_password_attempts = $1, locked_until = COALESCE($2, locked_until), updated_at = NOW()
           WHERE id = $3`,
          [nextFails, lockedUntil, account.id],
        );
        await writeAuditLog(sql, {
          admin: account,
          action: "admin_login_failed",
          targetType: "admin_account",
          targetId: account.id,
          targetEmail: account.email,
          note: lockedUntil ? `Locked for ${lockMins}m after ${nextFails} failed attempts` : null,
          ipAddress: ip,
          userAgent: ua,
        });
        if (lockedUntil) {
          return c.json(
            {
              error: "ACCOUNT_LOCKED",
              message: "Too many failed attempts. Account is temporarily locked.",
              retryAfterSeconds: lockMins * 60,
            },
            429,
          );
        }
      }

      return c.json({ error: "INVALID_CREDENTIALS", message: "Invalid email or password." }, 401);
    }

    await sql(
      `UPDATE admin_accounts SET failed_password_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE id = $1`,
      [account.id],
    );
    await clearRateLimit(sql, "login_email", email);

    const { rawToken, maxAgeSeconds } = await createAdminSession(sql, {
      adminId: account.id,
      twoFactorVerified: false,
      ipAddress: ip,
      userAgent: ua,
    });

    await writeAuditLog(sql, {
      admin: account,
      action: "admin_login_password_ok",
      targetType: "admin_account",
      targetId: account.id,
      targetEmail: account.email,
      ipAddress: ip,
      userAgent: ua,
    });

    c.header("Set-Cookie", buildSessionCookie(rawToken, { maxAgeSeconds, secure: secureCookie }));
    return c.json({
      ok: true,
      requiresTotpSetup: !account.totp_enabled,
      requiresTotpVerify: account.totp_enabled === true,
      admin: {
        id: account.id,
        email: account.email,
        full_name: account.full_name,
        role: account.role,
        totp_enabled: account.totp_enabled === true,
      },
    });
  });

  // GET /api/auth/invite-info?token=... — validates an invite token before acceptance
  app.get("/invite-info", async (c) => {
    const token = String(c.req.query("token") || "").trim();
    if (!token) {
      return c.json({ error: "INVALID_INVITE", message: "Invitation token is required." }, 400);
    }
    const tokenHash = sha256Hex(token);
    const rows = await sql(
      `SELECT id, email, full_name, role, expires_at, accepted_at, revoked_at
       FROM admin_invites WHERE token_hash = $1 LIMIT 1`,
      [tokenHash],
    );
    if (!rows.length) {
      return c.json({ error: "INVITE_NOT_FOUND", message: "Invitation link is invalid." }, 404);
    }
    const inv = rows[0];
    if (inv.revoked_at) {
      return c.json({ error: "INVITE_REVOKED", message: "This invitation has been revoked." }, 410);
    }
    if (inv.accepted_at) {
      return c.json({ error: "INVITE_USED", message: "This invitation has already been used." }, 410);
    }
    if (new Date(inv.expires_at).getTime() <= Date.now()) {
      return c.json({ error: "INVITE_EXPIRED", message: "This invitation has expired." }, 410);
    }
    return c.json({
      valid: true,
      email: inv.email,
      full_name: inv.full_name || "",
      role: inv.role,
      expires_at: inv.expires_at,
    });
  });

  // POST /api/auth/accept-invite — invite-only onboarding (creates pre-2FA session, forces 2FA setup)
  app.post("/accept-invite", async (c) => {
    const ip = getClientIp(c);
    const ua = getUserAgent(c);
    const body = await c.req.json().catch(() => ({}));
    const token = String(body.token || "").trim();
    const fullName = String(body.fullName || "").trim();
    const password = String(body.password || "");

    if (!token || !fullName) {
      return c.json({ error: "INVALID_INPUT", message: "Invite token and full name are required." }, 400);
    }
    const policyError = validatePasswordPolicy(password);
    if (policyError) {
      return c.json({ error: "WEAK_PASSWORD", message: policyError }, 400);
    }

    const tokenHash = sha256Hex(token);
    const passwordHash = await hashPassword(password);

    let createdAccount;
    try {
      createdAccount = await sql.transaction(async (tx) => {
        const invRows = await tx(
          `SELECT id, email, role, invited_by, expires_at, accepted_at, revoked_at
           FROM admin_invites
           WHERE token_hash = $1
           FOR UPDATE`,
          [tokenHash],
        );
        if (!invRows.length) throw Object.assign(new Error("Invitation link is invalid."), { status: 404 });
        const inv = invRows[0];
        if (inv.revoked_at) throw Object.assign(new Error("This invitation has been revoked."), { status: 410 });
        if (inv.accepted_at) throw Object.assign(new Error("This invitation has already been used."), { status: 410 });
        if (new Date(inv.expires_at).getTime() <= Date.now()) {
          throw Object.assign(new Error("This invitation has expired."), { status: 410 });
        }

        const existingAdmin = await tx(
          `SELECT id FROM admin_accounts WHERE LOWER(email) = LOWER($1) LIMIT 1`,
          [inv.email],
        );
        if (existingAdmin.length) {
          throw Object.assign(new Error("An admin account already exists for this email."), { status: 409 });
        }

        const [acct] = await tx(
          `INSERT INTO admin_accounts (email, full_name, role, status, password_hash, totp_enabled, invited_by)
           VALUES ($1, $2, $3, 'active', $4, false, $5)
           RETURNING id, email, full_name, role, totp_enabled`,
          [inv.email, fullName, inv.role, passwordHash, inv.invited_by],
        );

        await tx(`UPDATE admin_invites SET accepted_at = NOW() WHERE id = $1`, [inv.id]);
        await writeAuditLog(tx, {
          admin: acct,
          action: "admin_invite_accepted",
          targetType: "admin_account",
          targetId: acct.id,
          targetEmail: acct.email,
          newValue: { role: acct.role, full_name: acct.full_name },
          ipAddress: ip,
          userAgent: ua,
        });
        return acct;
      });
    } catch (err) {
      return c.json({ error: "INVITE_ERROR", message: err.message }, err.status || 400);
    }

    const { rawToken, maxAgeSeconds } = await createAdminSession(sql, {
      adminId: createdAccount.id,
      twoFactorVerified: false,
      ipAddress: ip,
      userAgent: ua,
    });
    c.header("Set-Cookie", buildSessionCookie(rawToken, { maxAgeSeconds, secure: secureCookie }));

    return c.json(
      {
        ok: true,
        requiresTotpSetup: true,
        admin: createdAccount,
      },
      201,
    );
  });

  // POST /api/auth/totp/setup — generates TOTP secret + QR for first-time enrollment
  app.post("/totp/setup", requireAdmin(sql, { allowPre2FA: true }), async (c) => {
    const admin = c.get("admin");
    if (admin.totp_enabled) {
      return c.json(
        { error: "TOTP_ALREADY_ENABLED", message: "2FA is already enabled on this account." },
        409,
      );
    }

    const secret = generateTotpSecret();
    const enc = encryptSecret(secret, encryptionKey, admin.id);
    await sql(
      `UPDATE admin_accounts SET totp_secret_enc = $1, totp_enabled = false, updated_at = NOW() WHERE id = $2`,
      [enc, admin.id],
    );

    const otpauthUri = buildOtpAuthUri({ secret, email: admin.email });
    const qrDataUrl = await buildQrDataUrl(otpauthUri);

    await writeAuditLog(sql, {
      admin,
      action: "admin_totp_setup_started",
      targetType: "admin_account",
      targetId: admin.id,
      targetEmail: admin.email,
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({
      secret,
      otpauthUri,
      qrDataUrl,
    });
  });

  // POST /api/auth/totp/verify — verifies 6-digit TOTP with atomic replay protection & rotates session
  app.post("/totp/verify", requireAdmin(sql, { allowPre2FA: true }), async (c) => {
    const admin = c.get("admin");
    const session = c.get("adminSession");
    const ip = getClientIp(c);
    const ua = getUserAgent(c);

    const body = await c.req.json().catch(() => ({}));
    const code = String(body.code || "").trim();
    if (!/^\d{6}$/.test(code)) {
      return c.json({ error: "INVALID_CODE", message: "Enter a valid 6-digit authenticator code." }, 400);
    }

    const [acct] = await sql(
      `SELECT id, email, full_name, role, totp_secret_enc, totp_enabled, failed_totp_attempts, locked_until
       FROM admin_accounts WHERE id = $1 LIMIT 1`,
      [admin.id],
    );
    if (!acct?.totp_secret_enc) {
      return c.json(
        { error: "TOTP_NOT_INITIALIZED", message: "Complete 2FA setup before verifying." },
        400,
      );
    }

    const secret = decryptSecret(acct.totp_secret_enc, encryptionKey, acct.id);
    const matchedStep = verifyTotpCode(secret, code);

    if (matchedStep === null) {
      const nextFails = (acct.failed_totp_attempts || 0) + 1;
      const shouldLock = nextFails >= 5;
      const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await sql(
        `UPDATE admin_accounts
         SET failed_totp_attempts = $1, locked_until = COALESCE($2, locked_until), updated_at = NOW()
         WHERE id = $3`,
        [nextFails, lockedUntil, acct.id],
      );
      await writeAuditLog(sql, {
        admin,
        action: "admin_totp_failed",
        targetType: "admin_account",
        targetId: acct.id,
        targetEmail: acct.email,
        note: shouldLock ? "Locked 15m and revoked session after 5 bad TOTP codes" : null,
        ipAddress: ip,
        userAgent: ua,
      });
      if (shouldLock) {
        await revokeSessionById(sql, session.sessionId);
        c.header("Set-Cookie", clearSessionCookie(secureCookie));
        return c.json(
          {
            error: "ACCOUNT_LOCKED",
            message: "Too many invalid 2FA codes. Account locked for 15 minutes.",
            retryAfterSeconds: 900,
          },
          429,
        );
      }
      return c.json({ error: "INVALID_TOTP", message: "Invalid authenticator code." }, 401);
    }

    // Atomic zero-reuse & monotonic time-step check inside a transaction
    let replayBlocked = false;
    await sql.transaction(async (tx) => {
      const maxRows = await tx(
        `SELECT MAX(time_step) AS max_step FROM admin_totp_used_codes WHERE admin_id = $1`,
        [acct.id],
      );
      const maxStep = maxRows[0]?.max_step != null ? Number(maxRows[0].max_step) : -1;
      if (matchedStep <= maxStep) {
        replayBlocked = true;
        return;
      }
      const inserted = await tx(
        `INSERT INTO admin_totp_used_codes (admin_id, time_step)
         VALUES ($1, $2)
         ON CONFLICT (admin_id, time_step) DO NOTHING
         RETURNING time_step`,
        [acct.id, matchedStep],
      );
      if (!inserted.length) {
        replayBlocked = true;
        return;
      }

      await tx(
        `UPDATE admin_accounts
         SET totp_enabled = true,
             totp_enrolled_at = COALESCE(totp_enrolled_at, NOW()),
             failed_totp_attempts = 0,
             last_login_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [acct.id],
      );
    });

    if (replayBlocked) {
      await writeAuditLog(sql, {
        admin,
        action: "admin_totp_replay_blocked",
        targetType: "admin_account",
        targetId: acct.id,
        targetEmail: acct.email,
        ipAddress: ip,
        userAgent: ua,
      });
      return c.json(
        {
          error: "TOTP_CODE_REUSED",
          message: "This authenticator code has already been used. Wait for the next 30-second code.",
        },
        401,
      );
    }

    // Rotate session token (session fixation defense)
    await revokeSessionById(sql, session.sessionId);
    const { rawToken, maxAgeSeconds } = await createAdminSession(sql, {
      adminId: acct.id,
      twoFactorVerified: true,
      ipAddress: ip,
      userAgent: ua,
    });

    await writeAuditLog(sql, {
      admin,
      action: acct.totp_enabled ? "admin_login_2fa_verified" : "admin_totp_enrolled",
      targetType: "admin_account",
      targetId: acct.id,
      targetEmail: acct.email,
      ipAddress: ip,
      userAgent: ua,
    });

    c.header("Set-Cookie", buildSessionCookie(rawToken, { maxAgeSeconds, secure: secureCookie }));
    return c.json({
      ok: true,
      twoFactorVerified: true,
      admin: {
        id: acct.id,
        email: acct.email,
        full_name: acct.full_name,
        role: acct.role,
        totp_enabled: true,
      },
    });
  });

  // POST /api/auth/logout
  app.post("/logout", requireAdmin(sql, { allowPre2FA: true }), async (c) => {
    const admin = c.get("admin");
    const session = c.get("adminSession");
    await revokeSessionById(sql, session.sessionId);
    await writeAuditLog(sql, {
      admin,
      action: "admin_logout",
      targetType: "admin_account",
      targetId: admin.id,
      targetEmail: admin.email,
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    c.header("Set-Cookie", clearSessionCookie(secureCookie));
    return c.json({ ok: true });
  });

  // POST /api/auth/change-password — requires full 2FA session
  app.post("/change-password", requireAdmin(sql), async (c) => {
    const admin = c.get("admin");
    const body = await c.req.json().catch(() => ({}));
    const currentPassword = String(body.currentPassword || "");
    const newPassword = String(body.newPassword || "");

    const policyError = validatePasswordPolicy(newPassword);
    if (policyError) {
      return c.json({ error: "WEAK_PASSWORD", message: policyError }, 400);
    }

    const [row] = await sql(`SELECT password_hash FROM admin_accounts WHERE id = $1`, [admin.id]);
    const valid = await verifyPassword(currentPassword, row?.password_hash);
    if (!valid) {
      return c.json({ error: "INVALID_CREDENTIALS", message: "Current password is incorrect." }, 401);
    }

    const nextHash = await hashPassword(newPassword);
    await sql(`UPDATE admin_accounts SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [
      nextHash,
      admin.id,
    ]);
    await revokeAllAdminSessions(sql, admin.id);
    const { rawToken, maxAgeSeconds } = await createAdminSession(sql, {
      adminId: admin.id,
      twoFactorVerified: true,
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    await writeAuditLog(sql, {
      admin,
      action: "admin_password_changed",
      targetType: "admin_account",
      targetId: admin.id,
      targetEmail: admin.email,
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    c.header("Set-Cookie", buildSessionCookie(rawToken, { maxAgeSeconds, secure: secureCookie }));
    return c.json({ ok: true });
  });

  return app;
}
