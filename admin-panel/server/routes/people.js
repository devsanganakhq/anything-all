import { Hono } from "hono";
import { generateToken, sha256Hex } from "../security/crypto.js";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { csvDownload, toCsv } from "../utils/csv.js";

/** WHERE clause shared by the member list and its CSV export. */
function memberFilter(c) {
  const q = String(c.req.query("q") || "").trim();
  const filter = String(c.req.query("filter") || "all").toLowerCase();
  const where = [];
  const params = [];
  const push = (val) => {
    params.push(val);
    return `$${params.length}`;
  };

  if (q) {
    const p = push(`%${q}%`);
    where.push(
      `(u.email ILIKE ${p} OR COALESCE(u.first_name,'') ILIKE ${p} OR COALESCE(u.last_name,'') ILIKE ${p} OR CAST(u.id AS TEXT) = ${push(q)})`,
    );
  }
  if (filter === "active") where.push(`COALESCE(u.is_suspended, false) = false`);
  else if (filter === "blocked") where.push(`COALESCE(u.is_suspended, false) = true`);
  else if (filter === "unverified") where.push(`au."emailVerified" IS NULL`);

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  return { whereSql, params, push };
}

/**
 * People / User Management routes (/api/users/*)
 * - Search users, Block/Unblock, Resend Verification Email (Owner & Editor)
 * - Permanent Delete User (OWNER ONLY — requires typed-email confirmation; never touches admin_audit_log)
 */
export function createPeopleRoutes({ sql, mailer = null }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  // GET /api/users/export (OWNER ONLY: the file holds members' personal details)
  app.get("/export", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const admin = c.get("admin");
    const { whereSql, params } = memberFilter(c);
    // Named columns only: never sign-in data.
    const rows = await sql(
      `SELECT u.id, u.first_name, u.last_name, u.email,
              CASE WHEN COALESCE(u.is_suspended, false) THEN 'blocked' ELSE 'active' END AS status,
              CASE WHEN au."emailVerified" IS NULL THEN 'no' ELSE 'yes' END AS email_verified,
              u.location, u.home_club_name AS home_club,
              CASE WHEN COALESCE((u.privacy_settings->>'profile_visible')::boolean, true) THEN 'public' ELSE 'private' END AS profile,
              (SELECT COUNT(*)::int FROM played_courses pc WHERE pc.user_id = u.id) AS courses_played,
              (SELECT COUNT(*)::int FROM course_rounds cr WHERE cr.user_id = u.id) AS rounds,
              (SELECT COUNT(*)::int FROM course_reviews rv WHERE rv.user_id = u.id AND rv.deleted_at IS NULL) AS reviews,
              u.created_at AS joined_at
       FROM users u
       LEFT JOIN auth_users au ON LOWER(au.email) = LOWER(u.email)
       ${whereSql}
       ORDER BY u.created_at DESC, u.id DESC`,
      params,
    );
    await writeAuditLog(sql, {
      admin,
      action: "members_exported",
      targetType: "user",
      newValue: { exported_rows: rows.length },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return csvDownload(
      c,
      "heathland-members",
      toCsv(
        ["id", "first_name", "last_name", "email", "status", "email_verified", "profile", "location", "home_club", "courses_played", "rounds", "reviews", "joined_at"],
        rows,
      ),
    );
  });

  // GET /api/users?q=&filter=all|active|blocked|unverified&page=1
  app.get("/", async (c) => {
    const page = Math.max(1, Number(c.req.query("page") || 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") || 50) || 50));
    const offset = (page - 1) * limit;
    const { whereSql, params, push } = memberFilter(c);

    const [{ total }] = await sql(
      `SELECT COUNT(*)::int AS total
       FROM users u
       LEFT JOIN auth_users au ON LOWER(au.email) = LOWER(u.email)
       ${whereSql}`,
      params,
    );

    const rows = await sql(
      `SELECT u.id, u.email, u.first_name, u.last_name, u.profile_photo_url,
              u.location, u.home_club_name, u.is_suspended, u.suspended_at,
              u.suspension_reason, u.created_at,
              au."emailVerified" AS email_verified_at
       FROM users u
       LEFT JOIN auth_users au ON LOWER(au.email) = LOWER(u.email)
       ${whereSql}
       ORDER BY u.created_at DESC, u.id DESC
       LIMIT ${push(limit)} OFFSET ${push(offset)}`,
      params,
    );

    return c.json({
      users: rows.map((u) => ({
        ...u,
        full_name: [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email,
        email_verified: Boolean(u.email_verified_at),
      })),
      total,
      page,
      limit,
    });
  });

  // POST /api/users/:id/block  { blocked: true|false, reason }
  app.post("/:id/block", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) {
      return c.json({ error: "INVALID_ID", message: "Invalid user id." }, 400);
    }

    const body = await c.req.json().catch(() => ({}));
    const blocked = Boolean(body.blocked);
    const reason = String(body.reason || "").trim() || null;

    const rows = await sql(
      `SELECT id, email, first_name, last_name, is_suspended, suspension_reason FROM users WHERE id = $1 LIMIT 1`,
      [id],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "User not found." }, 404);
    const target = rows[0];

    await sql.transaction(async (tx) => {
      await tx(
        `UPDATE users
         SET is_suspended = $1,
             suspended_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
             suspended_by_admin_id = CASE WHEN $1 THEN $2::uuid ELSE NULL END,
             suspension_reason = CASE WHEN $1 THEN $3 ELSE NULL END
         WHERE id = $4`,
        [blocked, admin.id, reason, id],
      );

      if (blocked) {
        await tx(
          `DELETE FROM auth_sessions
           WHERE "userId" IN (SELECT id FROM auth_users WHERE LOWER(email) = LOWER($1))`,
          [target.email],
        );
      }

      await writeAuditLog(tx, {
        admin,
        action: blocked ? "user_blocked" : "user_unblocked",
        targetType: "user",
        targetId: id,
        targetUserId: id,
        targetEmail: target.email,
        reason,
        previousValue: { is_suspended: target.is_suspended, suspension_reason: target.suspension_reason },
        newValue: { is_suspended: blocked, suspension_reason: blocked ? reason : null },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });

    return c.json({ ok: true, id, blocked });
  });

  // POST /api/users/:id/resend-verification
  app.post("/:id/resend-verification", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) {
      return c.json({ error: "INVALID_ID", message: "Invalid user id." }, 400);
    }

    const rows = await sql(
      `SELECT u.id, u.email, u.first_name, au."emailVerified" AS email_verified_at
       FROM users u
       LEFT JOIN auth_users au ON LOWER(au.email) = LOWER(u.email)
       WHERE u.id = $1 LIMIT 1`,
      [id],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "User not found." }, 404);
    const target = rows[0];

    if (target.email_verified_at) {
      return c.json(
        { error: "ALREADY_VERIFIED", message: "This user's email address is already verified." },
        409,
      );
    }

    const rawToken = generateToken(24);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await sql.transaction(async (tx) => {
      await tx(`DELETE FROM auth_verification_token WHERE LOWER(identifier) = LOWER($1)`, [
        target.email,
      ]);
      await tx(
        `INSERT INTO auth_verification_token (identifier, token, expires)
         VALUES ($1, $2, $3)`,
        [target.email.toLowerCase(), tokenHash, expiresAt],
      );

      await writeAuditLog(tx, {
        admin,
        action: "user_verification_resent",
        targetType: "user",
        targetId: id,
        targetUserId: id,
        targetEmail: target.email,
        newValue: { expires_at: expiresAt.toISOString() },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });

    let emailDispatched = false;
    if (mailer && typeof mailer.sendVerificationEmail === "function") {
      await mailer.sendVerificationEmail({
        to: target.email,
        firstName: target.first_name,
        token: rawToken,
      });
      emailDispatched = true;
    }

    return c.json({
      ok: true,
      id,
      email: target.email,
      expiresAt: expiresAt.toISOString(),
      emailDispatched,
    });
  });

  // DELETE /api/users/:id — OWNER ONLY permanent user deletion (never mutates admin_audit_log!)
  app.delete("/:id", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const owner = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) {
      return c.json({ error: "INVALID_ID", message: "Invalid user id." }, 400);
    }

    const body = await c.req.json().catch(() => ({}));
    const confirmEmail = String(body.confirmEmail || "").trim().toLowerCase();
    const reason = String(body.reason || "").trim() || "Permanent user deletion by Owner";

    const rows = await sql(
      `SELECT id, email, first_name, last_name, created_at FROM users WHERE id = $1 LIMIT 1`,
      [id],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "User not found." }, 404);
    const target = rows[0];

    if (!confirmEmail || confirmEmail !== target.email.toLowerCase()) {
      return c.json(
        {
          error: "CONFIRMATION_MISMATCH",
          message: "Type the user's exact email address to confirm permanent deletion.",
        },
        400,
      );
    }

    await sql.transaction(async (tx) => {
      // Courses whose totals include this member's activity.
      const affected = (
        await tx(
          `SELECT course_id FROM course_rounds WHERE user_id = $1
           UNION SELECT course_id FROM course_reviews WHERE user_id = $1
           UNION SELECT course_id FROM wishlist WHERE user_id = $1`,
          [id],
        )
      ).map((r) => r.course_id);

      // Helper using a savepoint so optional/drifted tables or columns never
      // abort permanent deletion on either preview or production schemas.
      let spIdx = 0;
      const safeExec = async (stmt, params) => {
        const sp = `del_user_sp_${++spIdx}`;
        await tx(`SAVEPOINT ${sp}`);
        try {
          await tx(stmt, params);
          await tx(`RELEASE SAVEPOINT ${sp}`);
        } catch (err) {
          // 42P01 = undefined_table, 42703 = undefined_column
          if (err?.code === "42P01" || err?.code === "42703") {
            await tx(`ROLLBACK TO SAVEPOINT ${sp}`);
            await tx(`RELEASE SAVEPOINT ${sp}`);
          } else {
            throw err;
          }
        }
      };

      // Clean up dependent user rows in safe FK order WITHOUT touching courses,
      // clubs, or admin_audit_log!
      const cleanups = [
        // 1. Notifications & push delivery (including cross-user refs to user's content/communities)
        `DELETE FROM push_outbox WHERE user_id = $1`,
        `DELETE FROM device_push_tokens WHERE user_id = $1`,
        `DELETE FROM notifications WHERE user_id = $1 OR from_user_id = $1`,
        `DELETE FROM notifications WHERE activity_id IN (SELECT id FROM activity_feed WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM notifications WHERE feed_post_id IN (SELECT id FROM feed_posts WHERE author_id = $1)`,
        `DELETE FROM notifications WHERE community_id IN (SELECT id FROM communities WHERE created_by = $1)`,
        `DELETE FROM notifications WHERE community_post_id IN (SELECT id FROM community_posts WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,

        // 2. Comments reports (if present) & Feed content
        `DELETE FROM comment_reports WHERE reporter_id = $1`,
        `DELETE FROM feed_post_reports WHERE reporter_id = $1 OR post_id IN (SELECT id FROM feed_posts WHERE author_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM feed_hidden_posts WHERE user_id = $1 OR post_id IN (SELECT id FROM feed_posts WHERE author_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM feed_reactions WHERE user_id = $1 OR post_id IN (SELECT id FROM feed_posts WHERE author_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `UPDATE feed_comments SET parent_comment_id = NULL WHERE parent_comment_id IN (SELECT id FROM feed_comments WHERE user_id = $1)`,
        `DELETE FROM feed_comments WHERE user_id = $1 OR post_id IN (SELECT id FROM feed_posts WHERE author_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM feed_posts WHERE author_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1)`,

        // 3. Round tags, rounds, reviews, lists, favourites
        `DELETE FROM course_round_tags WHERE tagged_user_id = $1 OR tagged_by_user_id = $1 OR round_id IN (SELECT id FROM course_rounds WHERE user_id = $1)`,
        `DELETE FROM course_review_reports WHERE reporter_id = $1 OR review_id IN (SELECT id FROM course_reviews WHERE user_id = $1)`,
        `DELETE FROM course_rounds WHERE user_id = $1`,
        `DELETE FROM course_reviews WHERE user_id = $1`,
        `DELETE FROM list_reviews WHERE user_id = $1`,
        `DELETE FROM list_completion_awards WHERE user_id = $1`,
        `DELETE FROM passport_favourites WHERE user_id = $1`,
        `UPDATE curated_lists SET created_by = NULL WHERE created_by = $1`,

        // 4. Detach activity_feed / moderation references before deleting photos
        `UPDATE activity_feed SET photo_id = NULL WHERE user_id = $1 OR photo_id IN (SELECT id FROM member_photos WHERE user_id = $1)`,
        `UPDATE activity_feed SET review_id = NULL WHERE user_id = $1 OR review_id IN (SELECT id FROM played_courses WHERE user_id = $1)`,
        `UPDATE course_photos SET approved_by = NULL WHERE approved_by = $1`,
        `UPDATE course_photos SET rejected_by = NULL WHERE rejected_by = $1`,
        `DELETE FROM course_photo_reports WHERE reported_by_user_id = $1 OR photo_id IN (SELECT id FROM course_photos WHERE user_id = $1)`,
        `DELETE FROM course_photo_likes WHERE user_id = $1 OR photo_id IN (SELECT id FROM course_photos WHERE user_id = $1)`,
        `DELETE FROM course_photos WHERE user_id = $1`,
        `DELETE FROM member_photos WHERE user_id = $1`,

        // 5. Communities (including content in communities owned by this user)
        `DELETE FROM community_reports WHERE reported_user_id = $1`,
        `DELETE FROM community_reports WHERE reporter_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1) OR post_id IN (SELECT id FROM community_posts WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM community_chat_messages WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1)`,
        `UPDATE community_chat_messages SET deleted_by = NULL WHERE deleted_by = $1`,
        `DELETE FROM community_reactions WHERE user_id = $1 OR post_id IN (SELECT id FROM community_posts WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM community_post_comments WHERE user_id = $1 OR post_id IN (SELECT id FROM community_posts WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM community_posts WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1)`,
        `DELETE FROM community_invites WHERE inviter_id = $1 OR invitee_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1)`,
        `DELETE FROM community_join_requests WHERE user_id = $1 OR reviewed_by = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1)`,
        `DELETE FROM community_members WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1)`,

        // 6. Activity feed
        `DELETE FROM activity_likes WHERE user_id = $1 OR activity_id IN (SELECT id FROM activity_feed WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM activity_comments WHERE user_id = $1 OR activity_id IN (SELECT id FROM activity_feed WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1))`,
        `DELETE FROM activity_feed WHERE user_id = $1 OR community_id IN (SELECT id FROM communities WHERE created_by = $1)`,

        // 7. Communities owned by user (now completely unreferenced)
        `DELETE FROM communities WHERE created_by = $1`,

        // 8. Memberships, achievements, social graph, played/wishlist
        `DELETE FROM user_club_memberships WHERE user_id = $1`,
        `DELETE FROM user_achievements WHERE user_id = $1`,
        `DELETE FROM friendships WHERE user_id = $1 OR friend_id = $1`,
        `DELETE FROM follows WHERE follower_id = $1 OR (followee_type = 'user' AND followee_id = $1)`,
        `DELETE FROM wishlist WHERE user_id = $1`,
        `DELETE FROM played_courses WHERE user_id = $1`,

        // 9. Optional/admin references
        `DELETE FROM moderation_notes WHERE target_user_id = $1 OR admin_user_id = $1`,
        `UPDATE users SET suspended_by = NULL WHERE suspended_by = $1`,
        `UPDATE user_reports SET reporter_user_id = NULL WHERE reporter_user_id = $1`,
        `UPDATE club_claims SET applicant_user_id = NULL WHERE applicant_user_id = $1`,
      ];

      for (const stmt of cleanups) {
        await safeExec(stmt, [id]);
      }

      // Remove auth tables by email
      await safeExec(`DELETE FROM auth_verification_token WHERE LOWER(identifier) = LOWER($1)`, [
        target.email,
      ]);
      await safeExec(`DELETE FROM password_reset_tokens WHERE LOWER(email) = LOWER($1)`, [target.email]);
      await safeExec(`DELETE FROM auth_users WHERE LOWER(email) = LOWER($1)`, [target.email]);

      // Delete primary user record
      await tx(`DELETE FROM users WHERE id = $1`, [id]);

      if (affected.length)
        await tx(
          `UPDATE courses c SET
             played_count = (SELECT COUNT(*) FROM course_rounds WHERE course_id = c.id),
             community_rating = (SELECT AVG(rating) FROM course_reviews WHERE course_id = c.id AND deleted_at IS NULL),
             wishlist_count = (SELECT COUNT(*) FROM wishlist WHERE course_id = c.id)
           WHERE c.id = ANY($1::int[])`,
          [affected],
        );

      // Append permanent deletion record to immutable admin_audit_log
      await writeAuditLog(tx, {
        admin: owner,
        action: "user_permanently_deleted",
        targetType: "user",
        targetId: id,
        targetUserId: id,
        targetEmail: target.email,
        reason,
        previousValue: {
          id: target.id,
          email: target.email,
          first_name: target.first_name,
          last_name: target.last_name,
        },
        newValue: { deleted: true },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
    });

    return c.json({ ok: true, deletedUserId: id, email: target.email });
  });

  return app;
}
