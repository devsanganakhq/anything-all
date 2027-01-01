import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { formatAdminCourseLabel } from "../utils/formatCourse.js";
import { csvDownload, toCsv } from "../utils/csv.js";

function extractDomain(emailOrUrl) {
  const s = String(emailOrUrl || "").trim().toLowerCase();
  if (!s) return null;
  if (s.includes("@")) return s.split("@")[1]?.replace(/^www\./, "") || null;
  try {
    const u = new URL(s.startsWith("http") ? s : `https://${s}`);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Club Claims verification routes (/api/club-claims/*)
 */
export function createClaimsRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  // The filter the list and its CSV export share.
  const claimFilter = (c) => {
    const status = String(c.req.query("status") || "pending").toLowerCase();

    const where = [];
    const params = [];
    if (status === "pending") {
      where.push(`cc.status IN ('pending', 'under_review')`);
    } else if (["approved", "rejected", "revoked"].includes(status)) {
      params.push(status);
      where.push(`cc.status = $1`);
    }

    return { whereSql: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
  };

  // GET /api/club-claims/export — every claim matching the current filter.
  app.get("/export", async (c) => {
    const { whereSql, params } = claimFilter(c);
    const rows = await sql(
      `SELECT cc.id, cc.status, cc.contact_name, cc.contact_email, c.club_name, c.name AS course_name,
              c.city, c.country, cc.created_at, cc.reviewed_at, ra.email AS reviewed_by
       FROM club_claims cc
       JOIN courses c ON c.id = cc.course_id
       LEFT JOIN admin_accounts ra ON ra.id = cc.reviewed_by_admin_id
       ${whereSql}
       ORDER BY cc.created_at DESC, cc.id DESC`,
      params,
    );
    await writeAuditLog(sql, {
      admin: c.get("admin"),
      action: "club_claims_exported",
      targetType: "club_claim",
      newValue: { exported_rows: rows.length },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return csvDownload(
      c,
      "heathland-club-claims",
      toCsv(["id", "status", "contact_name", "contact_email", "club_name", "course_name", "city", "country", "created_at", "reviewed_at", "reviewed_by"], rows),
    );
  });

  // GET /api/club-claims?status=pending|approved|rejected|all
  app.get("/", async (c) => {
    const { whereSql, params } = claimFilter(c);
    const page = Math.max(1, Number(c.req.query("page") || 1) || 1);
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") || 50) || 50));
    const [{ total }] = await sql(
      `SELECT COUNT(*)::int AS total
       FROM club_claims cc JOIN courses c ON c.id = cc.course_id
       ${whereSql}`,
      params,
    );

    const rows = await sql(
      `SELECT cc.*,
              c.club_name, c.name AS course_name, c.city, c.county, c.country, c.website AS club_website,
              c.is_claimed AS course_is_claimed,
              ra.email AS reviewed_by_email, ra.full_name AS reviewed_by_name
       FROM club_claims cc
       JOIN courses c ON c.id = cc.course_id
       LEFT JOIN admin_accounts ra ON ra.id = cc.reviewed_by_admin_id
       ${whereSql}
       ORDER BY CASE WHEN cc.status IN ('pending','under_review') THEN 0 ELSE 1 END, cc.created_at DESC, cc.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );

    const claims = rows.map((r) => {
      const emailDomain = extractDomain(r.contact_email);
      const siteDomain = extractDomain(r.club_website);
      const domainMatches = Boolean(emailDomain && siteDomain && emailDomain === siteDomain);
      return {
        ...r,
        formatted_course_label: formatAdminCourseLabel({
          club_name: r.club_name,
          name: r.course_name,
          city: r.city,
          county: r.county,
          country: r.country,
        }),
        email_domain: emailDomain,
        club_website_domain: siteDomain,
        domain_matches: domainMatches,
      };
    });

    return c.json({ claims, total, page, limit });
  });

  // PATCH /api/club-claims/:id  { action: 'approve'|'reject'|'revoke', rejectionReason? }
  app.patch("/:id", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) {
      return c.json({ error: "INVALID_ID", message: "Invalid claim id." }, 400);
    }

    const body = await c.req.json().catch(() => ({}));
    const action = ["approve", "reject", "revoke"].includes(body.action) ? body.action : null;
    const rejectionReason = String(body.rejectionReason || body.reason || "").trim() || null;

    if (!action) {
      return c.json({ error: "INVALID_ACTION", message: "Action must be approve, reject, or revoke." }, 400);
    }
    if ((action === "reject" || action === "revoke") && !rejectionReason) {
      return c.json(
        { error: "REASON_REQUIRED", message: "A reason is required when rejecting or revoking a claim." },
        400,
      );
    }

    const nextStatus = action === "approve" ? "approved" : action === "reject" ? "rejected" : "revoked";

    const result = await sql.transaction(async (tx) => {
      const locked = await tx(`SELECT * FROM club_claims WHERE id = $1 FOR UPDATE`, [id]);
      if (!locked.length) return { error: "NOT_FOUND", status: 404, message: "Claim not found." };
      const existing = locked[0];

      if (action === "approve") {
        if (existing.status === "approved") {
          return { error: "ALREADY_APPROVED", status: 409, message: "This claim is already approved." };
        }
        const dup = await tx(
          `SELECT id FROM club_claims WHERE course_id = $1 AND status = 'approved' AND id <> $2 LIMIT 1`,
          [existing.course_id, id],
        );
        if (dup.length) {
          return {
            error: "ALREADY_CLAIMED",
            status: 409,
            message: "This course already has an approved club claim.",
          };
        }
      } else if (action === "revoke" && existing.status !== "approved") {
        return { error: "NOT_APPROVED", status: 409, message: "Only approved claims can be revoked." };
      }

      const [claim] = await tx(
        `UPDATE club_claims
         SET status = $1,
             reviewed_by_admin_id = $2,
             reviewed_at = NOW(),
             rejection_reason = CASE WHEN $1 IN ('rejected', 'revoked') THEN $3 ELSE NULL END,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [nextStatus, admin.id, rejectionReason, id],
      );

      if (action === "approve") {
        if (existing.apply_to_all_club_courses && existing.hl_club_id) {
          await tx(
            `UPDATE courses SET is_claimed = true, updated_at = NOW() WHERE hl_club_id = $1 OR id = $2`,
            [existing.hl_club_id, existing.course_id],
          );
        } else {
          await tx(`UPDATE courses SET is_claimed = true, updated_at = NOW() WHERE id = $1`, [
            existing.course_id,
          ]);
        }
      } else if (action === "revoke") {
        if (existing.apply_to_all_club_courses && existing.hl_club_id) {
          await tx(
            `UPDATE courses c
                SET is_claimed = false, updated_at = NOW()
              WHERE (c.hl_club_id = $1 OR c.id = $2)
                AND NOT EXISTS (
                  SELECT 1 FROM club_claims oc
                   WHERE oc.status = 'approved'
                     AND oc.id <> $3
                     AND (oc.course_id = c.id OR (oc.apply_to_all_club_courses = true AND oc.hl_club_id = c.hl_club_id))
                )`,
            [existing.hl_club_id, existing.course_id, id],
          );
        } else {
          await tx(
            `UPDATE courses c
                SET is_claimed = false, updated_at = NOW()
              WHERE c.id = $1
                AND NOT EXISTS (
                  SELECT 1 FROM club_claims oc
                   WHERE oc.status = 'approved'
                     AND oc.id <> $2
                     AND (oc.course_id = c.id OR (oc.apply_to_all_club_courses = true AND oc.hl_club_id = c.hl_club_id))
                )`,
            [existing.course_id, id],
          );
        }
      }

      await writeAuditLog(tx, {
        admin,
        action: `club_claim_${nextStatus}`,
        targetType: "club_claim",
        targetId: id,
        targetEmail: existing.contact_email,
        reason: rejectionReason,
        previousValue: { status: existing.status, course_id: existing.course_id },
        newValue: { status: nextStatus, course_id: existing.course_id },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return { claim };
    });

    if (result.error) {
      return c.json({ error: result.error, message: result.message }, result.status);
    }

    return c.json({ ok: true, claim: result.claim });
  });

  return app;
}
