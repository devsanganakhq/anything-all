/**
 * POST /api/club-claims
 *
 * Submits an in-app club claim that lands in the Admin Panel's
 * Club Claims queue (`admin-panel/src/pages/ClaimsPage.jsx`).
 * The row must be shaped for `admin-panel/migrations/20261130_admin_panel.sql`
 * → `public.club_claims`.
 */

import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

const MAX_TEXT = 500;
const MAX_NOTES = 2000;

function cleanText(raw, max = MAX_TEXT) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function cleanEmail(raw) {
  const v = cleanText(raw, 320);
  if (!v) return null;
  // Minimal, intentional validation — the admin panel handles business rules.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v.toLowerCase() : null;
}

export async function POST(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch (err) {
    if (err?.code === "ACCOUNT_SUSPENDED") {
      return Response.json(
        { error: "account_suspended" },
        { status: 403 },
      );
    }
    return Response.json({ error: "unauthenticated" }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const courseId = Number.parseInt(body?.courseId, 10);
  if (!Number.isSafeInteger(courseId) || courseId <= 0) {
    return Response.json({ error: "course_required" }, { status: 400 });
  }
  const contactName = cleanText(body?.contactName);
  const contactEmail = cleanEmail(body?.contactEmail);
  if (!contactName || !contactEmail) {
    return Response.json(
      { error: "contact_name_and_email_required" },
      { status: 400 },
    );
  }

  const contactRole = cleanText(body?.contactRole);
  const contactPhone = cleanText(body?.contactPhone, 60);
  const preferredContactMethod = ["email", "phone"].includes(
    body?.preferredContactMethod,
  )
    ? body.preferredContactMethod
    : null;
  const authorisedRepresentative = Boolean(body?.authorisedRepresentative);
  const notes = cleanText(body?.notes, MAX_NOTES);

  try {
    const course = await sql(
      `SELECT id, hl_club_id FROM courses WHERE id = $1 AND COALESCE(is_hidden, false) = false LIMIT 1`,
      [courseId],
    );
    if (!course.length) {
      return Response.json({ error: "course_not_found" }, { status: 404 });
    }

    const hlClubId = course[0].hl_club_id?.trim() || null;
    const existing = await sql(
      hlClubId
        ? `SELECT id FROM club_claims
            WHERE (LOWER(TRIM(COALESCE(hl_club_id, ''))) = LOWER($1) OR course_id = $2)
              AND status IN ('pending', 'under_review', 'approved')
            LIMIT 1`
        : `SELECT id FROM club_claims
            WHERE course_id = $1
              AND status IN ('pending', 'under_review', 'approved')
            LIMIT 1`,
      hlClubId ? [hlClubId, courseId] : [courseId],
    );
    if (existing.length) {
      return Response.json(
        { error: "claim_already_open", claimId: existing[0].id },
        { status: 409 },
      );
    }

    const inserted = await sql(
      `INSERT INTO club_claims (
         course_id, hl_club_id, applicant_user_id,
         contact_name, contact_role, contact_email, contact_phone,
         preferred_contact_method, authorised_representative,
         notes, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending')
       RETURNING id, status, created_at`,
      [
        courseId,
        course[0].hl_club_id ?? null,
        userId,
        contactName,
        contactRole,
        contactEmail,
        contactPhone,
        preferredContactMethod,
        authorisedRepresentative,
        notes,
      ],
    );

    return Response.json(
      {
        ok: true,
        claim: {
          id: inserted[0].id,
          status: inserted[0].status,
          createdAt: inserted[0].created_at,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[POST /api/club-claims]", err?.message || err);
    return Response.json({ error: "server_error" }, { status: 500 });
  }
}
