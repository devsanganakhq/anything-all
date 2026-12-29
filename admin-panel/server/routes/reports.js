import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import {
  buildReportNotification,
  dispatchReportResolutionNotification,
} from "../utils/notifications.js";
import { formatAdminCourseLabel } from "../utils/formatCourse.js";
import { deliverPushDetailed, expoSend, queuePush } from "../utils/push.js";
import { csvDownload, toCsv } from "../utils/csv.js";

/**
 * Centralized Reports Inbox (/api/reports/*)
 * Handles missing_course, missing_club, and app_issue reports with
 * Mark as Done / Resolved checkbox + exact automated user notifications.
 */
export function createReportsRoutes({ sql, sendPush = expoSend }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  // The filter the list and its CSV export share.
  const reportFilter = (c) => {
    const status = String(c.req.query("status") || "open").toLowerCase();
    const type = String(c.req.query("type") || "all").toLowerCase();
    const q = String(c.req.query("q") || "").trim();

    const where = [];
    const params = [];
    const push = (val) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (status === "open") where.push(`r.status IN ('open', 'in_review')`);
    else if (status === "resolved") where.push(`r.status IN ('resolved', 'dismissed')`);

    if (["missing_course", "missing_club", "app_issue"].includes(type)) {
      where.push(`r.report_type = ${push(type)}`);
    }

    if (q) {
      const p = push(`%${q}%`);
      where.push(
        `(COALESCE(r.club_name,'') ILIKE ${p} OR COALESCE(r.course_name,'') ILIKE ${p} OR COALESCE(r.title,'') ILIKE ${p} OR COALESCE(r.description,'') ILIKE ${p} OR COALESCE(r.location_text,'') ILIKE ${p} OR COALESCE(r.country,'') ILIKE ${p} OR COALESCE(r.reporter_email,'') ILIKE ${p} OR COALESCE(u.email,'') ILIKE ${p})`,
      );
    }

    return { whereSql: where.length ? `WHERE ${where.join(" AND ")}` : "", params };
  };

  // GET /api/reports/export — every report matching the current filter.
  app.get("/export", async (c) => {
    const { whereSql, params } = reportFilter(c);
    const rows = await sql(
      `SELECT r.id, r.report_type, r.status, r.title, r.club_name, r.course_name, r.location_text, r.country,
              r.description, COALESCE(r.reporter_email, u.email) AS reporter_email, r.created_at,
              r.resolved_at, ra.email AS resolved_by
       FROM user_reports r
       LEFT JOIN users u ON u.id = r.reporter_user_id
       LEFT JOIN admin_accounts ra ON ra.id = r.resolved_by_admin_id
       ${whereSql}
       ORDER BY r.created_at DESC, r.id DESC`,
      params,
    );
    await writeAuditLog(sql, {
      admin: c.get("admin"),
      action: "reports_exported",
      targetType: "report",
      newValue: { exported_rows: rows.length },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return csvDownload(
      c,
      "heathland-reports",
      toCsv(
        ["id", "report_type", "status", "title", "club_name", "course_name", "location_text", "country", "description", "reporter_email", "created_at", "resolved_at", "resolved_by"],
        rows,
      ),
    );
  });

  // GET /api/reports?status=open|resolved|all&type=all|missing_course|missing_club|app_issue&q=
  app.get("/", async (c) => {
    const { whereSql, params } = reportFilter(c);
    const page = Math.max(1, parseInt(c.req.query("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50", 10) || 50));
    const [{ total }] = await sql(
      `SELECT COUNT(*)::int AS total FROM user_reports r LEFT JOIN users u ON u.id = r.reporter_user_id ${whereSql}`,
      params,
    );

    const rows = await sql(
      `SELECT r.*,
              u.email AS user_email,
              TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')) AS user_full_name,
              ra.email AS resolved_by_email,
              ra.full_name AS resolved_by_name,
              c.club_name AS linked_club_name,
              c.name AS linked_course_name,
              c.city AS linked_city,
              c.county AS linked_county,
              c.country AS linked_country
       FROM user_reports r
       LEFT JOIN users u ON u.id = r.reporter_user_id
       LEFT JOIN admin_accounts ra ON ra.id = r.resolved_by_admin_id
       LEFT JOIN courses c ON c.id = r.resolved_course_id
       ${whereSql}
       ORDER BY CASE WHEN r.status IN ('open','in_review') THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit],
    );

    const countsRows = await sql(
      `SELECT report_type, COUNT(*)::int AS cnt
       FROM user_reports
       WHERE status IN ('open', 'in_review')
       GROUP BY report_type`,
    );
    const openCounts = { total: 0, missing_course: 0, missing_club: 0, app_issue: 0 };
    for (const row of countsRows) {
      openCounts[row.report_type] = row.cnt;
      openCounts.total += row.cnt;
    }

    const reports = rows.map((r) => ({
      ...r,
      reporter_display_name: r.reporter_name || r.user_full_name || r.reporter_email || r.user_email || "Member",
      reporter_display_email: r.reporter_email || r.user_email || null,
      resolved_course_label: r.resolved_course_id
        ? formatAdminCourseLabel({
            club_name: r.linked_club_name,
            name: r.linked_course_name,
            city: r.linked_city,
            county: r.linked_county,
            country: r.linked_country,
          })
        : null,
      notification_preview: buildReportNotification(r.report_type, {
        resolvedCourseId: r.resolved_course_id,
      }),
    }));

    return c.json({ reports, openCounts, total, page, limit });
  });

  // POST /api/reports/:id/resolve — Mark as Done / Resolved + trigger exact automated notification
  app.post("/:id/resolve", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) {
      return c.json({ error: "INVALID_ID", message: "Invalid report id." }, 400);
    }

    const body = await c.req.json().catch(() => ({}));
    const resolvedCourseId =
      body.resolvedCourseId != null && body.resolvedCourseId !== ""
        ? Number(body.resolvedCourseId)
        : null;
    const resolutionNote = String(body.resolutionNote || "").trim() || null;
    const skipCourseLink = body.skipCourseLink === true;
    const sendNotification = body.sendNotification !== false;

    const rows = await sql(`SELECT * FROM user_reports WHERE id = $1 LIMIT 1`, [id]);
    if (!rows.length) {
      return c.json({ error: "NOT_FOUND", message: "Report not found." }, 404);
    }
    const existing = rows[0];

    if (existing.status === "resolved") {
      return c.json({ error: "ALREADY_RESOLVED", message: "Report is already marked as resolved." }, 409);
    }

    if (existing.report_type === "missing_course" && !resolvedCourseId && !skipCourseLink) {
      return c.json(
        {
          error: "COURSE_LINK_REQUIRED",
          message:
            "Select the newly added course so the user's 'Go to club/course now' link opens the exact course page.",
        },
        400,
      );
    }

    if (resolvedCourseId) {
      const courseRows = await sql(`SELECT id FROM courses WHERE id = $1 LIMIT 1`, [resolvedCourseId]);
      if (!courseRows.length) {
        return c.json({ error: "COURSE_NOT_FOUND", message: "Selected course does not exist." }, 400);
      }
    }

    const result = await sql.transaction(async (tx) => {
      let notification = null;
      let pushJobs = [];
      if (sendNotification) {
        notification = await dispatchReportResolutionNotification(tx, existing, {
          resolvedCourseId,
        });
        if (notification) {
          pushJobs = await queuePush(tx, {
            notificationId: notification.id,
            userId: existing.reporter_user_id,
          });
        }
      }

      const [updated] = await tx(
        `UPDATE user_reports
         SET status = 'resolved',
             resolved_course_id = $1,
             resolution_note = $2,
             resolved_by_admin_id = $3,
             resolved_at = NOW(),
             notification_id = COALESCE($4, notification_id),
             updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [resolvedCourseId, resolutionNote, admin.id, notification?.id || null, id],
      );

      await writeAuditLog(tx, {
        admin,
        action: "report_resolved",
        targetType: "user_report",
        targetId: id,
        targetUserId: existing.reporter_user_id,
        targetEmail: existing.reporter_email,
        reason: resolutionNote,
        previousValue: { status: existing.status, resolved_course_id: existing.resolved_course_id },
        newValue: {
          status: "resolved",
          report_type: existing.report_type,
          resolved_course_id: resolvedCourseId,
          notification_id: notification?.id || null,
          notification_sent: Boolean(notification),
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return { report: updated, notification, pushJobs };
    });

    const { pushJobs, ...saved } = result;
    const pushResult = await deliverPushDetailed(sql, sendPush, pushJobs, {
      notificationId: saved.notification?.id,
      message: saved.notification?.message,
      targetPath: saved.notification?.target_path,
    });

    let tokenCount = pushJobs.length;
    if (!tokenCount && existing.reporter_user_id) {
      const [tc] = await sql(
        `SELECT COUNT(*)::int AS cnt FROM device_push_tokens WHERE user_id = $1`,
        [existing.reporter_user_id],
      );
      tokenCount = tc?.cnt ?? 0;
    }

    const delivery = {
      inAppCreated: Boolean(saved.notification),
      pushSent: pushResult.sent,
      pushFailed: pushResult.failed,
      pushErrors: pushResult.errors,
      tokenCount,
      skippedReason: !sendNotification
        ? "notification_disabled"
        : !existing.reporter_user_id
          ? "no_reporter_account"
          : !saved.notification
            ? "already_notified"
            : tokenCount === 0
              ? "no_push_token"
              : pushJobs.length === 0
                ? "push_disabled_by_user"
                : null,
    };

    return c.json({ ok: true, ...saved, pushSent: pushResult.sent, delivery });
  });

  // POST /api/reports/:id/notify — Retry sending in-app & push notification to the reporter
  app.post("/:id/notify", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) {
      return c.json({ error: "INVALID_ID", message: "Invalid report id." }, 400);
    }

    const rows = await sql(`SELECT * FROM user_reports WHERE id = $1 LIMIT 1`, [id]);
    if (!rows.length) {
      return c.json({ error: "NOT_FOUND", message: "Report not found." }, 404);
    }
    const report = rows[0];
    if (!report.reporter_user_id) {
      return c.json(
        { error: "NO_REPORTER", message: "This report has no linked Heathland Links user account to notify." },
        400,
      );
    }

    const body = await c.req.json().catch(() => ({}));
    let resolvedCourseId = report.resolved_course_id || null;
    if (body.resolvedCourseId != null && body.resolvedCourseId !== "") {
      const parsed = Number(body.resolvedCourseId);
      if (!Number.isInteger(parsed) || parsed < 1) {
        return c.json({ error: "INVALID_COURSE_ID", message: "resolvedCourseId must be a valid course ID." }, 400);
      }
      const [existsCourse] = await sql(`SELECT id FROM courses WHERE id = $1 LIMIT 1`, [parsed]);
      if (!existsCourse) {
        return c.json({ error: "COURSE_NOT_FOUND", message: "Selected course does not exist." }, 404);
      }
      resolvedCourseId = parsed;
    }

    const { notification, pushJobs } = await sql.transaction(async (tx) => {
      let notif = null;
      if (report.notification_id) {
        const existingNotif = await tx(
          `SELECT id, notification_type, message, cta_label, target_path, course_id
             FROM notifications WHERE id = $1 LIMIT 1`,
          [report.notification_id],
        );
        notif = existingNotif[0] || null;
      }
      if (!notif) {
        notif = await dispatchReportResolutionNotification(tx, report, { resolvedCourseId });
      }
      if (!notif) {
        const byKey = await tx(
          `SELECT id, notification_type, message, cta_label, target_path, course_id
             FROM notifications WHERE event_key = $1 LIMIT 1`,
          [`user_report_resolved:${report.id}`],
        );
        notif = byKey[0] || null;
      }
      if (notif && resolvedCourseId && (!notif.course_id || !notif.target_path)) {
        const payload = buildReportNotification(report.report_type, { resolvedCourseId });
        const [updatedNotif] = await tx(
          `UPDATE notifications
              SET course_id = COALESCE(course_id, $1),
                  target_path = COALESCE(target_path, $2),
                  cta_label = COALESCE(cta_label, $3),
                  read_at = NULL
            WHERE id = $4
            RETURNING id, notification_type, message, cta_label, target_path, course_id`,
          [resolvedCourseId, payload.targetPath, payload.ctaLabel, notif.id],
        );
        if (updatedNotif) notif = updatedNotif;
      }

      if (notif && !report.notification_id) {
        await tx(
          `UPDATE user_reports SET notification_id = $1, resolved_course_id = COALESCE(resolved_course_id, $2), updated_at = NOW() WHERE id = $3`,
          [notif.id, resolvedCourseId, id],
        );
      }

      let jobs = [];
      if (notif) {
        // Clear any previous push_outbox row for this notification so retry sends cleanly
        await tx(`DELETE FROM push_outbox WHERE notification_id = $1`, [notif.id]);
        jobs = await queuePush(tx, {
          notificationId: notif.id,
          userId: report.reporter_user_id,
        });
      }

      await writeAuditLog(tx, {
        admin,
        action: "report_notification_retried",
        targetType: "user_report",
        targetId: id,
        targetUserId: report.reporter_user_id,
        newValue: { notification_id: notif?.id || null, resolved_course_id: resolvedCourseId },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });

      return { notification: notif, pushJobs: jobs };
    });

    const pushResult = await deliverPushDetailed(sql, sendPush, pushJobs, {
      notificationId: notification?.id,
      message: notification?.message,
      targetPath: notification?.target_path,
    });

    const [tc] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM device_push_tokens WHERE user_id = $1`,
      [report.reporter_user_id],
    );

    return c.json({
      ok: true,
      notification,
      pushSent: pushResult.sent,
      delivery: {
        inAppCreated: Boolean(notification),
        pushSent: pushResult.sent,
        pushFailed: pushResult.failed,
        pushErrors: pushResult.errors,
        tokenCount: tc?.cnt ?? 0,
      },
    });
  });

  // POST /api/reports/:id/dismiss — Dismiss report without sending resolution notification
  app.post("/:id/dismiss", async (c) => {
    const admin = c.get("admin");
    const id = Number(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const resolutionNote = String(body.resolutionNote || "").trim() || null;

    if (!Number.isFinite(id)) {
      return c.json({ error: "INVALID_ID", message: "Invalid report id." }, 400);
    }

    const rows = await sql(`SELECT * FROM user_reports WHERE id = $1 LIMIT 1`, [id]);
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Report not found." }, 404);
    const existing = rows[0];

    const [updated] = await sql.transaction(async (tx) => {
      const res = await tx(
        `UPDATE user_reports
         SET status = 'dismissed',
             resolution_note = $1,
             resolved_by_admin_id = $2,
             resolved_at = NOW(),
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [resolutionNote, admin.id, id],
      );
      await writeAuditLog(tx, {
        admin,
        action: "report_dismissed",
        targetType: "user_report",
        targetId: id,
        targetUserId: existing.reporter_user_id,
        reason: resolutionNote,
        previousValue: { status: existing.status },
        newValue: { status: "dismissed" },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return res;
    });

    return c.json({ ok: true, report: updated });
  });

  return app;
}
