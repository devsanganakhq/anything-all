/**
 * /api/user/profile — GET and POST
 *
 * GET  — returns the full profile row + stats + club memberships for the
 *        authenticated user.
 * POST — updates editable profile fields for the authenticated user.
 *
 * Identity is always resolved via getSessionUserId() which maps
 *   session email → users.id
 * The client NEVER sends a user_id — it is always resolved server-side.
 *
 * UPDATE strategy — dynamic SET clause (no boolean SQL parameters):
 *   Fields the client sends are always written to the row (direct assignment).
 *   Fields the client omits are excluded from the SET clause entirely.
 *   first_name is required — COALESCE keeps the existing value if null is sent.
 *   All other optional fields allow null (explicitly clearing bio/location/handicap).
 *   profile_photo_url — only written when explicitly present in the request body.
 *   home_club_id / home_club_name / member_since — only written if present in body.
 */

import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET(request) {
  let userId;
  try {
    userId = await getSessionUserId(request); // ← pass request: enables mobile Bearer fallback
  } catch (err) {
    const status =
      err.code === "UNAUTHENTICATED"
        ? 401
        : err.code === "ACCOUNT_SUSPENDED"
          ? 403
          : 500;
    return Response.json(
      { error: err.code ?? "auth_error", message: err.message },
      { status },
    );
  }

  try {
    const userRows = await sql(
      `SELECT
          u.id, u.email,
          u.first_name, u.last_name,
          TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')) AS name,
          u.profile_photo_url, u.location, u.bio,
          u.home_club_id, u.home_hl_club_id, u.home_club_name, u.member_since,
          u.handicap, u.privacy_settings, u.notification_settings, u.created_at,
          au."emailVerified" AS email_verified_at,
          (au.id IS NULL OR au."emailVerified" IS NOT NULL) AS email_verified
        FROM users u
        LEFT JOIN LATERAL (
          SELECT id, "emailVerified"
            FROM auth_users
           WHERE LOWER(TRIM(email)) = LOWER(TRIM(u.email))
           ORDER BY ("emailVerified" IS NOT NULL) DESC, id ASC
           LIMIT 1
        ) au ON true
        WHERE u.id = $1`,
      [userId],
    );

    if (userRows.length === 0) {
      return Response.json(
        { error: "not_found", message: "User not found" },
        { status: 404 },
      );
    }

    const stats = await sql(
      `SELECT
          (SELECT COUNT(*)::int FROM played_courses    WHERE user_id=$1) AS courses_played,
          (SELECT COUNT(*)::int FROM wishlist          WHERE user_id=$1) AS wishlist_count,
          (SELECT COUNT(*)::int FROM friendships       WHERE (user_id=$1 OR friend_id=$1) AND status='accepted') AS friends_count,
          (SELECT COUNT(*)::int FROM community_members WHERE user_id=$1) AS communities_count`,
      [userId],
    );

    const memberships = await sql(
      `SELECT
          ucm.id, ucm.club_id, ucm.hl_club_id, ucm.club_name, ucm.membership_type,
          ucm.display_order, ucm.visibility, ucm.verified_status, ucm.joined_year,
          COALESCE(c.id, c2.id) AS course_id,
          COALESCE(c.city, c2.city) AS club_city,
          COALESCE(c.country, c2.country) AS club_country
        FROM user_club_memberships ucm
        LEFT JOIN courses c ON ucm.club_id = c.id
        LEFT JOIN LATERAL (
          SELECT id, city, country FROM courses
           WHERE ucm.club_id IS NULL
             AND ucm.hl_club_id IS NOT NULL
             AND LOWER(TRIM(hl_club_id)) = LOWER(TRIM(ucm.hl_club_id))
           ORDER BY id ASC LIMIT 1
        ) c2 ON true
        WHERE ucm.user_id = $1
        ORDER BY
          CASE ucm.membership_type WHEN 'home' THEN 0 ELSE 1 END,
          ucm.display_order ASC`,
      [userId],
    );

    return Response.json({
      profile: { ...userRows[0], ...stats[0] },
      memberships,
    });
  } catch (error) {
    console.error("[GET /api/user/profile]", { userId, error: error.message });
    return Response.json(
      { error: "server_error", message: "Failed to fetch profile" },
      { status: 500 },
    );
  }
}

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request) {
  // ── Auth ────────────────────────────────────────────────────────────────────
  let userId;
  try {
    userId = await getSessionUserId(request); // ← pass request: enables mobile Bearer fallback
  } catch (err) {
    console.warn("[POST /api/user/profile] auth error:", err.code, err.message);
    if (err.code === "UNAUTHENTICATED" || err.code === "AUTH_ERROR") {
      return Response.json(
        {
          error: "session_expired",
          message: "Your session has expired. Please sign in again.",
        },
        { status: 401 },
      );
    }
    if (err.code === "ACCOUNT_SUSPENDED") {
      return Response.json(
        {
          error: "account_suspended",
          message: "This account is suspended. Please contact support.",
        },
        { status: 403 },
      );
    }
    return Response.json(
      { error: "auth_error", message: "Authentication error." },
      { status: 500 },
    );
  }

  // ── Parse body ───────────────────────────────────────────────────────────────
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "invalid_request", message: "Invalid request body." },
      { status: 400 },
    );
  }

  const {
    firstName,
    lastName,
    location,
    bio,
    homeClubId,
    homeHlClubId,
    homeClubName,
    memberSince,
    handicap,
    profilePhotoUrl,
  } = body;

  // ── Validation ────────────────────────────────────────────────────────────────
  const trimmedFirst =
    typeof firstName === "string" ? firstName.trim() : firstName;
  if (
    trimmedFirst !== undefined &&
    trimmedFirst !== null &&
    trimmedFirst === ""
  ) {
    return Response.json(
      {
        error: "validation",
        field: "first_name",
        message: "First name cannot be empty.",
      },
      { status: 400 },
    );
  }

  const trimmedBio = typeof bio === "string" ? bio.trim() : bio;
  if (trimmedBio && trimmedBio.length > 280) {
    return Response.json(
      {
        error: "validation",
        field: "bio",
        message: "Your bio must be 280 characters or fewer.",
      },
      { status: 400 },
    );
  }

  // Normalise handicap — blank/null → SQL NULL, non-numeric → reject
  let handicapValue = null;
  if (handicap !== undefined && handicap !== null && handicap !== "") {
    handicapValue =
      typeof handicap === "number" ? handicap : parseFloat(handicap);
    if (isNaN(handicapValue)) {
      return Response.json(
        {
          error: "validation",
          field: "handicap",
          message: "Handicap must be a valid number.",
        },
        { status: 400 },
      );
    }
  }

  // ── Build dynamic SET clause ──────────────────────────────────────────────────
  // We never pass boolean values to SQL parameters.
  // Fields not present in the body are omitted from the SET clause entirely —
  // this preserves their existing values without any COALESCE trickery.
  const setClauses = [];
  const params = [];

  const push = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  // first_name: required field — use COALESCE so a null sent in error doesn't wipe it
  if ("firstName" in body) {
    const v = trimmedFirst || null;
    setClauses.push(`first_name = COALESCE(${push(v)}, first_name)`);
  }

  // Optional text fields — direct assignment so the user can clear them
  if ("lastName" in body) {
    const v = typeof lastName === "string" ? lastName.trim() || null : null;
    setClauses.push(`last_name = ${push(v)}`);
  }
  if ("location" in body) {
    const v = typeof location === "string" ? location.trim() || null : null;
    setClauses.push(`location = ${push(v)}`);
  }
  if ("bio" in body) {
    setClauses.push(`bio = ${push(trimmedBio || null)}`);
  }
  if ("handicap" in body) {
    setClauses.push(`handicap = ${push(handicapValue)}`);
  }

  // Club / membership fields (keyed by hl_club_id — Addition E)
  let resolvedHomeHlClubId =
    typeof homeHlClubId === "string" ? homeHlClubId.trim() || null : undefined;
  let resolvedHomeClubId = "homeClubId" in body ? (homeClubId ?? null) : undefined;
  let resolvedHomeClubName =
    "homeClubName" in body
      ? typeof homeClubName === "string"
        ? homeClubName.trim() || null
        : null
      : undefined;

  if (resolvedHomeHlClubId) {
    const [match] = await sql(
      `SELECT id, hl_club_id, COALESCE(NULLIF(TRIM(club_name), ''), TRIM(name)) AS club_name
         FROM courses WHERE LOWER(TRIM(hl_club_id)) = LOWER($1) ORDER BY id ASC LIMIT 1`,
      [resolvedHomeHlClubId],
    );
    if (match) {
      resolvedHomeHlClubId = match.hl_club_id;
      if (resolvedHomeClubId == null) resolvedHomeClubId = match.id;
      if (!resolvedHomeClubName && match.club_name) resolvedHomeClubName = match.club_name;
    }
  } else if (resolvedHomeClubId) {
    const [match] = await sql(
      `SELECT NULLIF(TRIM(COALESCE(hl_club_id, '')), '') AS hl_club_id,
              COALESCE(NULLIF(TRIM(club_name), ''), TRIM(name)) AS club_name
         FROM courses WHERE id = $1 LIMIT 1`,
      [resolvedHomeClubId],
    );
    if (match?.hl_club_id) resolvedHomeHlClubId = match.hl_club_id;
    if (match?.club_name && !resolvedHomeClubName) resolvedHomeClubName = match.club_name;
  }

  if (resolvedHomeClubId !== undefined) {
    setClauses.push(`home_club_id = ${push(resolvedHomeClubId)}`);
  }
  if ("homeHlClubId" in body || resolvedHomeHlClubId !== undefined) {
    setClauses.push(`home_hl_club_id = ${push(resolvedHomeHlClubId ?? null)}`);
  }
  if (resolvedHomeClubName !== undefined) {
    setClauses.push(`home_club_name = ${push(resolvedHomeClubName)}`);
  }
  if ("memberSince" in body) {
    setClauses.push(`member_since = ${push(memberSince ?? null)}`);
  }

  // Profile photo — only written when the key is explicitly present in the body.
  // This prevents a "save without new photo" from accidentally clearing the existing URL.
  if ("profilePhotoUrl" in body) {
    let photoVal = null;
    if (typeof profilePhotoUrl === "string" && profilePhotoUrl.trim()) {
      const trimmed = profilePhotoUrl.trim();
      if (trimmed.length > 2048) {
        return Response.json(
          { error: "invalid_photo_url", message: "Profile photo URL is too long." },
          { status: 400 },
        );
      }
      let parsedUrl;
      try {
        parsedUrl = new URL(trimmed);
      } catch {
        return Response.json(
          { error: "invalid_photo_url", message: "Invalid profile photo URL." },
          { status: 400 },
        );
      }
      if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
        return Response.json(
          { error: "invalid_photo_url", message: "Profile photo URL must use HTTPS." },
          { status: 400 },
        );
      }
      photoVal = trimmed;
    }
    setClauses.push(`profile_photo_url = ${push(photoVal)}`);
  }

  // Nothing to update — return current profile unchanged (safe projection only)
  if (setClauses.length === 0) {
    try {
      const current = await sql(
        `SELECT id, email, first_name, last_name,
                profile_photo_url, location, bio,
                home_club_id, home_hl_club_id, home_club_name, member_since,
                handicap, privacy_settings, notification_settings, created_at
           FROM users WHERE id = $1 LIMIT 1`,
        [userId],
      );
      return Response.json({ profile: current[0] ?? null });
    } catch (err) {
      return Response.json({ profile: null }, { status: 500 });
    }
  }

  // ── Execute update ────────────────────────────────────────────────────────────
  const userIdRef = push(userId);

  try {
    const updated = await sql(
      `UPDATE users
          SET ${setClauses.join(", ")}
        WHERE id = ${userIdRef}
        RETURNING
          id, email, first_name, last_name,
          profile_photo_url, location, bio,
          home_club_id, home_hl_club_id, home_club_name, member_since,
          handicap, privacy_settings, notification_settings, created_at`,
      params,
    );

    if (!updated.length) {
      console.error("[POST /api/user/profile] UPDATE returned 0 rows", {
        userId,
      });
      return Response.json(
        { error: "not_found", message: "User profile not found." },
        { status: 404 },
      );
    }

    const saved = updated[0];
    // Keep auth_users name/image in sync so JWT/session displays match users table
    if ("firstName" in body || "lastName" in body || "profilePhotoUrl" in body) {
      const fullName = [saved.first_name, saved.last_name]
        .filter(Boolean)
        .join(" ")
        .trim();
      await sql(
        `UPDATE auth_users
            SET name = COALESCE(NULLIF($2, ''), name),
                image = CASE WHEN $3::boolean THEN $4 ELSE image END
          WHERE LOWER(TRIM(email)) = LOWER(TRIM($1))`,
        [
          saved.email,
          fullName,
          "profilePhotoUrl" in body,
          saved.profile_photo_url ?? null,
        ],
      ).catch(() => {});
    }

    // Keep home row in user_club_memberships in sync when home club changed
    if (
      resolvedHomeClubId !== undefined ||
      "homeHlClubId" in body ||
      resolvedHomeClubName !== undefined
    ) {
      const hasHome = Boolean(
        saved.home_hl_club_id || saved.home_club_id || saved.home_club_name,
      );
      if (!hasHome) {
        await sql(
          `DELETE FROM user_club_memberships WHERE user_id = $1 AND membership_type = 'home'`,
          [userId],
        ).catch(() => {});
      } else {
        const existingHome = await sql(
          `SELECT id FROM user_club_memberships WHERE user_id = $1 AND membership_type = 'home' LIMIT 1`,
          [userId],
        ).catch(() => []);
        if (existingHome.length > 0) {
          await sql(
            `UPDATE user_club_memberships
                SET club_id = $2, hl_club_id = $3, club_name = $4
              WHERE id = $1`,
            [
              existingHome[0].id,
              saved.home_club_id ?? null,
              saved.home_hl_club_id ?? null,
              saved.home_club_name || "Home Club",
            ],
          ).catch(() => {});
        } else {
          await sql(
            `INSERT INTO user_club_memberships
               (user_id, club_id, hl_club_id, club_name, membership_type, display_order, visibility)
             VALUES ($1, $2, $3, $4, 'home', 0, 'public')`,
            [
              userId,
              saved.home_club_id ?? null,
              saved.home_hl_club_id ?? null,
              saved.home_club_name || "Home Club",
            ],
          ).catch(() => {});
        }
      }
    }

    return Response.json({ profile: updated[0] });
  } catch (error) {
    // Log safe diagnostic info — never log passwords, tokens, or PII beyond userId
    console.error("[POST /api/user/profile] SQL error:", {
      userId,
      setClauses,
      paramCount: params.length,
      pgCode: error.code,
      pgMessage: error.message,
    });
    return Response.json(
      {
        error: "server_error",
        message: "Unable to update profile due to a server error.",
      },
      { status: 500 },
    );
  }
}
