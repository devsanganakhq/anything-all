import { Hono } from "hono";
import { generateToken, sha256Hex } from "../security/crypto.js";
import { getClientIp, getUserAgent, requireAdmin, revokeAllAdminSessions } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";

/**
 * Owner-only Team & Invites routes (/api/admins/*).
 * Every route strictly enforces `ownerOnly: true` -> Editors receive 403 OWNER_REQUIRED.
 */
export function createTeamRoutes({ sql, adminAppUrl = "http://localhost:4100", mailer = null }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql, { ownerOnly: true }));

  app.get("/", async (c) => {
    const admins = await sql(
      `SELECT id, email, full_name, role, status, totp_enabled, totp_enrolled_at, last_login_at, created_at
       FROM admin_accounts
       ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, created_at ASC`,
    );
    const invites = await sql(
      `SELECT i.id, i.email, i.full_name, i.role, i.expires_at, i.accepted_at, i.revoked_at, i.created_at,
              a.email AS invited_by_email, a.full_name AS invited_by_name
       FROM admin_invites i
       LEFT JOIN admin_accounts a ON a.id = i.invited_by
       ORDER BY i.created_at DESC
       LIMIT 100`,
    );
    return c.json({ admins, invites });
  });

  // POST /api/admins/invites — create single-use 48h invite link
  app.post("/invites", async (c) => {
    const owner = c.get("admin");
    const body = await c.req.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase();
    const fullName = String(body.fullName || "").trim() || null;
    const role = body.role === "owner" ? "owner" : body.role === "editor" ? "editor" : null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return c.json({ error: "INVALID_EMAIL", message: "A valid email address is required." }, 400);
    }
    if (!role) {
      return c.json({ error: "INVALID_ROLE", message: "Role must be 'owner' or 'editor'." }, 400);
    }

    const existingAcct = await sql(
      `SELECT id FROM admin_accounts WHERE LOWER(email) = $1 LIMIT 1`,
      [email],
    );
    if (existingAcct.length) {
      return c.json(
        { error: "ALREADY_EXISTS", message: "An admin account already exists for this email." },
        409,
      );
    }

    const rawToken = generateToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

    // Revoke any prior expired/pending invite for this email cleanly
    await sql(
      `UPDATE admin_invites SET revoked_at = NOW()
       WHERE LOWER(email) = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
      [email],
    );

    const [invite] = await sql(
      `INSERT INTO admin_invites (email, full_name, role, token_hash, invited_by, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, full_name, role, expires_at, created_at`,
      [email, fullName, role, tokenHash, owner.id, expiresAt],
    );

    const base = adminAppUrl.replace(/\/$/, "");
    const inviteUrl = `${base}/invite/${rawToken}`;

    let emailSent = false;
    if (mailer?.sendInvite) {
      await mailer
        .sendInvite({ to: email, role, inviteUrl, invitedBy: owner.full_name })
        .then(() => {
          emailSent = true;
        })
        .catch((err) => console.error("[admin-invite-email]", err?.message || err));
    }

    await writeAuditLog(sql, {
      admin: owner,
      action: "admin_invited",
      targetType: "admin_invite",
      targetId: invite.id,
      targetEmail: email,
      newValue: { email, role, expires_at: expiresAt.toISOString() },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ invite, inviteUrl, token: rawToken, emailSent }, 201);
  });

  // DELETE /api/admins/invites/:id — revoke invite
  app.delete("/invites/:id", async (c) => {
    const owner = c.get("admin");
    const id = c.req.param("id");
    const rows = await sql(
      `UPDATE admin_invites SET revoked_at = NOW()
       WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL
       RETURNING id, email, role`,
      [id],
    );
    if (!rows.length) {
      return c.json({ error: "NOT_FOUND", message: "Active invite not found." }, 404);
    }

    await writeAuditLog(sql, {
      admin: owner,
      action: "admin_invite_revoked",
      targetType: "admin_invite",
      targetId: id,
      targetEmail: rows[0].email,
      previousValue: { status: "pending", role: rows[0].role },
      newValue: { status: "revoked" },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ ok: true });
  });

  // PATCH /api/admins/:id/role — switch Owner <-> Editor (cannot demote self or last active Owner)
  app.patch("/:id/role", async (c) => {
    const owner = c.get("admin");
    const targetId = c.req.param("id");
    const body = await c.req.json().catch(() => ({}));
    const nextRole = body.role;

    if (nextRole !== "owner" && nextRole !== "editor") {
      return c.json({ error: "INVALID_ROLE", message: "Role must be 'owner' or 'editor'." }, 400);
    }
    if (targetId === owner.id) {
      return c.json({ error: "SELF_ACTION_FORBIDDEN", message: "You cannot change your own role." }, 400);
    }

    const rows = await sql(
      `SELECT id, email, role, status FROM admin_accounts WHERE id = $1 LIMIT 1`,
      [targetId],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Admin account not found." }, 404);
    const target = rows[0];

    if (target.role === "owner" && nextRole === "editor") {
      const [{ count }] = await sql(
        `SELECT COUNT(*)::int AS count FROM admin_accounts WHERE role = 'owner' AND status = 'active'`,
      );
      if (count <= 1) {
        return c.json({ error: "LAST_OWNER", message: "At least one active Owner is required." }, 400);
      }
    }

    await sql(`UPDATE admin_accounts SET role = $1, updated_at = NOW() WHERE id = $2`, [
      nextRole,
      targetId,
    ]);

    await writeAuditLog(sql, {
      admin: owner,
      action: "admin_role_changed",
      targetType: "admin_account",
      targetId,
      targetEmail: target.email,
      previousValue: { role: target.role },
      newValue: { role: nextRole },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ ok: true, id: targetId, role: nextRole });
  });

  // PATCH /api/admins/:id/status — enable/disable admin (revokes sessions when disabled)
  app.patch("/:id/status", async (c) => {
    const owner = c.get("admin");
    const targetId = c.req.param("id");
    const body = await c.req.json().catch(() => ({}));
    const nextStatus = body.status;

    if (nextStatus !== "active" && nextStatus !== "disabled") {
      return c.json({ error: "INVALID_STATUS", message: "Status must be 'active' or 'disabled'." }, 400);
    }
    if (targetId === owner.id && nextStatus === "disabled") {
      return c.json({ error: "SELF_ACTION_FORBIDDEN", message: "You cannot disable your own account." }, 400);
    }

    const rows = await sql(
      `SELECT id, email, role, status FROM admin_accounts WHERE id = $1 LIMIT 1`,
      [targetId],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Admin account not found." }, 404);
    const target = rows[0];

    if (target.role === "owner" && nextStatus === "disabled") {
      const [{ count }] = await sql(
        `SELECT COUNT(*)::int AS count FROM admin_accounts WHERE role = 'owner' AND status = 'active'`,
      );
      if (count <= 1) {
        return c.json({ error: "LAST_OWNER", message: "Cannot disable the last active Owner." }, 400);
      }
    }

    await sql(
      `UPDATE admin_accounts
       SET status = $1,
           disabled_at = CASE WHEN $1 = 'disabled' THEN NOW() ELSE NULL END,
           disabled_by = CASE WHEN $1 = 'disabled' THEN $2::uuid ELSE NULL END,
           updated_at = NOW()
       WHERE id = $3`,
      [nextStatus, owner.id, targetId],
    );
    if (nextStatus === "disabled") {
      await revokeAllAdminSessions(sql, targetId);
    }

    await writeAuditLog(sql, {
      admin: owner,
      action: nextStatus === "disabled" ? "admin_disabled" : "admin_enabled",
      targetType: "admin_account",
      targetId,
      targetEmail: target.email,
      previousValue: { status: target.status },
      newValue: { status: nextStatus },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ ok: true, id: targetId, status: nextStatus });
  });

  // DELETE /api/admins/:id — soft-disables and revokes all sessions (preserves audit history)
  app.delete("/:id", async (c) => {
    const owner = c.get("admin");
    const targetId = c.req.param("id");
    if (targetId === owner.id) {
      return c.json({ error: "SELF_ACTION_FORBIDDEN", message: "You cannot remove your own account." }, 400);
    }

    const rows = await sql(
      `SELECT id, email, role, status FROM admin_accounts WHERE id = $1 LIMIT 1`,
      [targetId],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Admin account not found." }, 404);
    const target = rows[0];

    if (target.role === "owner" && target.status === "active") {
      const [{ count }] = await sql(
        `SELECT COUNT(*)::int AS count FROM admin_accounts WHERE role = 'owner' AND status = 'active'`,
      );
      if (count <= 1) {
        return c.json({ error: "LAST_OWNER", message: "Cannot remove the last active Owner." }, 400);
      }
    }

    await sql(
      `UPDATE admin_accounts SET status = 'disabled', disabled_at = NOW(), disabled_by = $1, updated_at = NOW() WHERE id = $2`,
      [owner.id, targetId],
    );
    await revokeAllAdminSessions(sql, targetId);

    await writeAuditLog(sql, {
      admin: owner,
      action: "admin_removed",
      targetType: "admin_account",
      targetId,
      targetEmail: target.email,
      previousValue: { role: target.role, status: target.status },
      newValue: { status: "disabled" },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ ok: true });
  });

  // POST /api/admins/:id/reset-totp — forces re-enrollment on next login
  app.post("/:id/reset-totp", async (c) => {
    const owner = c.get("admin");
    const targetId = c.req.param("id");
    const rows = await sql(
      `SELECT id, email FROM admin_accounts WHERE id = $1 LIMIT 1`,
      [targetId],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Admin account not found." }, 404);

    await sql(
      `UPDATE admin_accounts SET totp_enabled = false, totp_secret_enc = NULL, updated_at = NOW() WHERE id = $1`,
      [targetId],
    );
    await sql(`DELETE FROM admin_totp_used_codes WHERE admin_id = $1`, [targetId]);
    await revokeAllAdminSessions(sql, targetId);

    await writeAuditLog(sql, {
      admin: owner,
      action: "admin_totp_reset",
      targetType: "admin_account",
      targetId,
      targetEmail: rows[0].email,
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });

    return c.json({ ok: true });
  });

  return app;
}
