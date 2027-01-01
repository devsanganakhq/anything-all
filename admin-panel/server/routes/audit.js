import { Hono } from "hono";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { csvDownload, toCsv } from "../utils/csv.js";

/**
 * Strictly read-only Immutable Audit Log routes (/api/audit-log).
 * Any mutating method (POST/PUT/PATCH/DELETE) returns 405 Method Not Allowed.
 */
export function createAuditRoutes({ sql }) {
  const app = new Hono();

  app.get("/", requireAdmin(sql), async (c) => {
    const q = String(c.req.query("q") || "").trim();
    const actor = String(c.req.query("actor") || "").trim();
    const role = String(c.req.query("role") || "").trim();
    const action = String(c.req.query("action") || "").trim();
    const from = String(c.req.query("from") || "").trim();
    const to = String(c.req.query("to") || "").trim();
    const page = Math.max(1, Number(c.req.query("page") || 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50) || 50));
    const offset = (page - 1) * limit;

    const where = [];
    const params = [];
    const push = (val) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (q) {
      const p = push(`%${q}%`);
      where.push(
        `(action ILIKE ${p} OR actor_email ILIKE ${p} OR COALESCE(target_id,'') ILIKE ${p} OR COALESCE(target_email,'') ILIKE ${p} OR COALESCE(reason,'') ILIKE ${p} OR COALESCE(note,'') ILIKE ${p})`,
      );
    }
    if (actor) where.push(`actor_email = ${push(actor)}`);
    if (role) where.push(`actor_role = ${push(role)}`);
    if (action) where.push(`action = ${push(action)}`);
    if (from) where.push(`created_at >= ${push(from)}::timestamptz`);
    if (to) where.push(`created_at <= (${push(to)}::date + INTERVAL '1 day')`);

    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const [{ total }] = await sql(
      `SELECT COUNT(*)::int AS total FROM admin_audit_log ${clause}`,
      params,
    );
    const entries = await sql(
      `SELECT id, admin_account_id, actor_email, actor_role, action,
              target_type, target_id, target_user_id, target_email,
              reason, note, previous_value, new_value, ip_address, created_at
       FROM admin_audit_log
       ${clause}
       ORDER BY created_at DESC, id DESC
       LIMIT ${push(limit)} OFFSET ${push(offset)}`,
      params,
    );

    const actors = await sql(
      `SELECT DISTINCT actor_email FROM admin_audit_log ORDER BY actor_email ASC`,
    );
    const actions = await sql(
      `SELECT DISTINCT action FROM admin_audit_log ORDER BY action ASC`,
    );

    return c.json({
      entries,
      total,
      page,
      limit,
      filters: {
        actors: actors.map((r) => r.actor_email),
        actions: actions.map((r) => r.action),
      },
    });
  });

  app.get("/export", requireAdmin(sql, { ownerOnly: true }), async (c) => {
    const admin = c.get("admin");
    const entries = await sql(
      `SELECT id, actor_email, actor_role, action, target_type, target_id, target_email,
              reason, note, previous_value, new_value, ip_address, created_at
       FROM admin_audit_log
       ORDER BY created_at DESC, id DESC
       LIMIT 5000`,
    );
    await writeAuditLog(sql, {
      admin,
      action: "audit_log_exported",
      targetType: "admin_audit_log",
      newValue: { exported_rows: entries.length },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return csvDownload(
      c,
      "heathland-audit-log",
      toCsv(
        ["id", "created_at", "actor_email", "actor_role", "action", "target_type", "target_id",
          "target_email", "reason", "note", "previous_value", "new_value", "ip_address"],
        entries,
      ),
    );
  });

  // Explicitly block any mutation verb on the audit log
  const rejectMutation = (c) =>
    c.json(
      { error: "AUDIT_LOG_IMMUTABLE", message: "Audit log is strictly append-only and read-only." },
      405,
    );
  app.post("*", rejectMutation);
  app.put("*", rejectMutation);
  app.patch("*", rejectMutation);
  app.delete("*", rejectMutation);

  return app;
}
