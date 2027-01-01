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

  // The main admin is the first Owner account. Only they can delete accounts for
  // good, and no one else can demote or disable them.
  const mainAdminId = async (db = sql) =>
    (await db(`SELECT id FROM admin_accounts WHERE role = 'owner' ORDER BY created_at, id LIMIT 1`))[0]?.id ?? null;
  const protectedAccount = (c) =>
    c.json({ error: "MAIN_ADMIN", message: "The main admin account cannot be changed by another admin." }, 403);
  const mainOnly = (c) =>
    c.json({ error: "MAIN_ADMIN_REQUIRED", message: "Only the main admin can delete accounts." }, 403);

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
    const mainId = await mainAdminId();
    return c.json({
      admins: admins.map((a) => ({ ...a, is_main: a.id === mainId })),
      invites,
      viewerIsMain: c.get("admin").id === mainId,
    });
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

  // DELETE /api/admins/invites — clear every expired or revoked invitation (main admin).
  // Registered before "/:id" so "invites" is never read as an account id.
  app.delete("/invites", async (c) => {
    const owner = c.get("admin");
    if (owner.id !== (await mainAdminId())) return mainOnly(c);
    const removed = await sql(
      `DELETE FROM admin_invites WHERE accepted_at IS NULL AND (revoked_at IS NOT NULL OR expires_at <= NOW())
       RETURNING email`,
    );
    if (removed.length)
      await writeAuditLog(sql, {
        admin: owner,
        action: "admin_invites_cleared",
        targetType: "admin_invite",
        previousValue: { emails: removed.map((r) => r.email) },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    return c.json({ ok: true, removed: removed.length });
  });

  // DELETE /api/admins/invites/:id — revoke a pending invite; the main admin can
  // also clear a finished one from the list.
  app.delete("/invites/:id", async (c) => {
    const owner = c.get("admin");
    const id = c.req.param("id");
    const [old] = await sql(
      `SELECT email, role FROM admin_invites
        WHERE id::text = $1 AND (accepted_at IS NOT NULL OR revoked_at IS NOT NULL OR expires_at <= NOW())`,
      [id],
    );
    if (old) {
      if (owner.id !== (await mainAdminId())) return mainOnly(c);
      await sql(`DELETE FROM admin_invites WHERE id::text = $1`, [id]);
      await writeAuditLog(sql, {
        admin: owner,
        action: "admin_invite_deleted",
        targetType: "admin_invite",
        targetId: id,
        targetEmail: old.email,
        previousValue: { role: old.role },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return c.json({ ok: true, removed: true });
    }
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

    if (target.id === (await mainAdminId())) return protectedAccount(c);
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

    if (nextStatus === "disabled" && target.id === (await mainAdminId())) return protectedAccount(c);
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

  // DELETE /api/admins/:id — permanent, main admin only, confirmed by typing the
  // email. The audit log keeps everything the person did.
  app.delete("/:id", async (c) => {
    const owner = c.get("admin");
    const targetId = c.req.param("id");
    const mainId = await mainAdminId();
    if (owner.id !== mainId) return mainOnly(c);
    if (targetId === owner.id) {
      return c.json({ error: "SELF_ACTION_FORBIDDEN", message: "You cannot delete your own account." }, 400);
    }
    const body = await c.req.json().catch(() => ({}));
    const [target] = await sql(
      `SELECT id, email, full_name, role, status FROM admin_accounts WHERE id::text = $1`,
      [targetId],
    );
    if (!target) return c.json({ error: "NOT_FOUND", message: "Admin account not found." }, 404);
    if (String(body.confirmEmail || "").trim().toLowerCase() !== target.email.toLowerCase()) {
      return c.json({ error: "CONFIRMATION_MISMATCH", message: "Type the exact email address to confirm." }, 400);
    }

    await sql.transaction(async (tx) => {
      // Invitations: drop theirs; those they sent now show the main admin.
      await tx(`DELETE FROM admin_invites WHERE LOWER(email) = LOWER($1)`, [target.email]);
      await tx(`UPDATE admin_invites SET invited_by = $1 WHERE invited_by = $2`, [owner.id, target.id]);
      // Sessions and used 2FA codes go with the account.
      await tx(`DELETE FROM admin_accounts WHERE id = $1`, [target.id]);
      await writeAuditLog(tx, {
        admin: owner,
        action: "admin_deleted",
        targetType: "admin_account",
        targetId: target.id,
        targetEmail: target.email,
        previousValue: { full_name: target.full_name, role: target.role, status: target.status },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });
    return c.json({ ok: true });
  });
  // POST /api/admins/:id/reset-totp — forces re-enrollment on next login
  app.post("/:id/reset-totp", async (c) => {
    const owner = c.get("admin");
    const targetId = c.req.param("id");
    if (String(targetId) === String(owner.id)) {
      return c.json({ error: "SELF_ACTION", message: "You cannot reset your own 2FA here." }, 400);
    }
    const mainId = await mainAdminId();
    if (mainId && String(targetId) === String(mainId)) {
      return c.json({ error: "MAIN_ADMIN_PROTECTED", message: "The main admin's 2FA cannot be reset by another owner." }, 403);
    }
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
