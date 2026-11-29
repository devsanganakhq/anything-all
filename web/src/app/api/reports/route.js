/**
 * POST /api/reports
 *
 * In-app reporting entry point for:
 *   - missing_course  (Explore search → no match)
 *   - missing_club    (Profile → Club Memberships → no match)
 *   - app_issue       (Profile → Support & Help → Report an issue)
 *
 * Writes directly to `public.user_reports` as defined in
 * `admin-panel/migrations/20261130_admin_panel.sql`, so each new submission
 * appears in the Admin Panel's Reports Inbox (`admin-panel/src/pages/ReportsPage.jsx`).
 */

import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

const REPORT_TYPES = new Set(["missing_course", "missing_club", "app_issue"]);
const MAX_SHORT = 280;
const MAX_DESC = 4000;

function cleanText(raw, max = MAX_SHORT) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function cleanDeviceInfo(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const allow = [
    "platform",
    "os_version",
    "app_version",
    "device_model",
    "locale",
  ];
  const out = {};
  for (const key of allow) {
    const v = raw[key];
    if (typeof v === "string" && v.trim()) {
      out[key] = v.trim().slice(0, 120);
    }
  }
  return out;
}

export async function POST(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch (err) {
    if (err?.code === "ACCOUNT_SUSPENDED") {
      return Response.json({ error: "account_suspended" }, { status: 403 });
    }
    return Response.json({ error: "unauthenticated" }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const reportType = typeof body?.reportType === "string" ? body.reportType : null;
  if (!REPORT_TYPES.has(reportType)) {
    return Response.json(
      { error: "invalid_report_type" },
      { status: 400 },
    );
  }

  const clubName = cleanText(body?.clubName);
  const courseName = cleanText(body?.courseName);
  const country = cleanText(body?.country, 100);
  const locationText = cleanText(body?.locationText);
  const website = cleanText(body?.website, 500);
  const appSection = cleanText(body?.appSection, 120);
  const description = cleanText(body?.description, MAX_DESC) || "";
  const title = cleanText(body?.title);
  const deviceInfo = cleanDeviceInfo(body?.deviceInfo);

  // Type-specific minimum fields
  if (reportType === "missing_course" && (!clubName || !courseName)) {
    return Response.json(
      { error: "club_and_course_required" },
      { status: 400 },
    );
  }
  if (reportType === "missing_club" && !clubName) {
    return Response.json(
      { error: "club_name_required" },
      { status: 400 },
    );
  }
  if (reportType === "app_issue" && !description) {
    return Response.json(
      { error: "description_required" },
      { status: 400 },
    );
  }

  try {
    const user = await sql(
      `SELECT id, email,
              NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), '') AS full_name
         FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    if (!user.length) {
      return Response.json({ error: "profile_not_found" }, { status: 404 });
    }
    const reporterEmail = user[0].email ?? null;
    const reporterName = user[0].full_name ?? null;

    const inserted = await sql(
      `INSERT INTO user_reports (
         reporter_user_id, reporter_email, reporter_name,
         report_type, status, title,
         club_name, course_name, location_text, country,
         app_section, website, description, device_info
       ) VALUES ($1,$2,$3,$4,'open',$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
       RETURNING id, report_type, status, created_at`,
      [
        userId,
        reporterEmail,
        reporterName,
        reportType,
        title,
        clubName,
        courseName,
        locationText,
        country,
        appSection,
        website,
        description,
        JSON.stringify(deviceInfo),
      ],
    );

    return Response.json(
      {
        ok: true,
        report: {
          id: inserted[0].id,
          reportType: inserted[0].report_type,
          status: inserted[0].status,
          createdAt: inserted[0].created_at,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[POST /api/reports]", err?.message || err);
    return Response.json({ error: "server_error" }, { status: 500 });
  }
}
