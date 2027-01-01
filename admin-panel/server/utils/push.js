/**
 * Phone push for notifications the admin panel creates. Rows go into the same
 * `push_outbox` the app server uses, so anything that fails here is retried by
 * the app server's push job.
 */

/** Sends messages to Expo and returns one ticket per message. */
export async function expoSend(messages) {
  const headers = { "Content-Type": "application/json" };
  if (process.env.EXPO_ACCESS_TOKEN) {
    headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  }
  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify(messages),
  });
  if (!response.ok) throw new Error("Push provider unavailable");
  const { data } = await response.json();
  return Array.isArray(data) ? data : [data];
}

/**
 * Queue the push inside the same transaction as the notification. The rows are
 * leased for five minutes so the app server cannot send them a second time
 * while `deliverPush` is working.
 */
export async function queuePush(tx, { notificationId, userId }) {
  return tx(
    `INSERT INTO push_outbox (notification_id, token, user_id, attempts, available_at)
     SELECT $1::int, t.token, t.user_id, 1, NOW() + INTERVAL '5 minutes'
       FROM device_push_tokens t
       JOIN users u ON u.id = t.user_id
      WHERE t.user_id = $2
        AND COALESCE(u.is_suspended, false) = false
        AND COALESCE((u.notification_settings->>'reports')::boolean,
                     (u.notification_settings->>'push_enabled')::boolean, true)
     ON CONFLICT (notification_id, token) DO NOTHING
     RETURNING id, token`,
    [notificationId, userId],
  );
}

/** Send queued rows after the transaction has committed. Never throws. */
export async function deliverPushDetailed(sql, send, jobs, { notificationId, message, targetPath }) {
  if (!jobs?.length) return { sent: 0, failed: 0, errors: [] };
  let sent = 0;
  let failed = 0;
  const errors = [];
  try {
    const tickets = await send(
      jobs.map((job) => ({
        to: job.token,
        title: "Heathland Links",
        body: message,
        sound: "default",
        channelId: "default",
        priority: "high",
        data: { path: targetPath, notificationId },
      })),
    );
    for (let i = 0; i < jobs.length; i++) {
      const ticket = tickets[i];
      if (ticket?.status === "ok") {
        await sql(
          `UPDATE push_outbox SET sent_at = NOW(), ticket_id = $2, last_error = NULL WHERE id = $1`,
          [jobs[i].id, ticket.id],
        );
        sent++;
      } else if (ticket?.details?.error === "DeviceNotRegistered") {
        failed++;
        errors.push("DeviceNotRegistered");
        await sql(`DELETE FROM device_push_tokens WHERE token = $1`, [jobs[i].token]);
        await sql(`UPDATE push_outbox SET attempts = 6, last_error = 'DeviceNotRegistered' WHERE id = $1`, [jobs[i].id]);
      } else {
        failed++;
        const code = ticket?.details?.error || ticket?.message || "PushRejected";
        errors.push(code);
        await sql(`UPDATE push_outbox SET available_at = NOW(), last_error = $2 WHERE id = $1`, [
          jobs[i].id,
          code,
        ]);
      }
    }
  } catch (err) {
    failed = jobs.length;
    errors.push(err?.message || "ProviderUnavailable");
    console.error("[admin-push-error]", err?.message || err);
    await sql(
      `UPDATE push_outbox SET available_at = NOW(), last_error = 'ProviderUnavailable'
        WHERE notification_id = $1 AND sent_at IS NULL`,
      [notificationId],
    ).catch(() => {});
  }
  return { sent, failed, errors };
}

export async function deliverPush(sql, send, jobs, payload) {
  const { sent } = await deliverPushDetailed(sql, send, jobs, payload);
  return sent;
}
