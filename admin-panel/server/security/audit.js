/**
 * Append-only immutable Audit Log writer.
 * Every admin mutation (and auth security event) MUST call writeAuditLog.
 */
export async function writeAuditLog(
  sql,
  {
    admin = null,
    actorEmail = null,
    actorRole = null,
    action,
    targetType = null,
    targetId = null,
    targetUserId = null,
    targetEmail = null,
    reason = null,
    note = null,
    previousValue = null,
    newValue = null,
    ipAddress = null,
    userAgent = null,
  },
) {
  const email = admin?.email || actorEmail || "system@heathlandlinks.com";
  const role = admin?.role || actorRole || "system";
  const accountId = admin?.id || null;

  await sql(
    `INSERT INTO admin_audit_log (
       admin_account_id, actor_email, actor_role, action,
       target_type, target_id, target_user_id, target_email,
       reason, note, previous_value, new_value, ip_address, user_agent
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$14)`,
    [
      accountId,
      email,
      role,
      action,
      targetType,
      targetId != null ? String(targetId) : null,
      targetUserId != null ? Number(targetUserId) : null,
      targetEmail,
      reason,
      note,
      previousValue != null ? JSON.stringify(previousValue) : null,
      newValue != null ? JSON.stringify(newValue) : null,
      ipAddress,
      userAgent,
    ],
  );
}
