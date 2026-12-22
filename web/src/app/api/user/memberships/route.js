/**
 * GET    /api/user/memberships          — own memberships (all visibility levels)
 * POST   /api/user/memberships          — add a membership
 * PUT    /api/user/memberships          — update (visibility, joined_year, reorder)
 * DELETE /api/user/memberships          — remove a membership
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

// ── GET ───────────────────────────────────────────────────────────────────────
export async function GET(request) {
  const userId = await getSessionUserId(request);

  try {
    const memberships = await sql(
      `SELECT
          ucm.id,
          ucm.user_id,
          ucm.club_id,
          ucm.hl_club_id,
          ucm.club_name,
          ucm.membership_type,
          ucm.display_order,
          ucm.visibility,
          ucm.verified_status,
          ucm.joined_year,
          ucm.created_at,
          COALESCE(c.id, rep.id)        AS course_id,
          COALESCE(c.city, rep.city)    AS club_city,
          COALESCE(c.county, rep.county) AS club_county,
          COALESCE(c.country, rep.country) AS club_country,
          COALESCE(c.course_type, rep.course_type) AS course_type
        FROM user_club_memberships ucm
        LEFT JOIN courses c ON ucm.club_id = c.id
        LEFT JOIN LATERAL (
          SELECT id, city, county, country, course_type
            FROM courses c2
           WHERE ucm.hl_club_id IS NOT NULL
             AND LOWER(c2.hl_club_id) = LOWER(ucm.hl_club_id)
           ORDER BY c2.id ASC
           LIMIT 1
        ) rep ON true
        WHERE ucm.user_id = $1
        ORDER BY
          CASE ucm.membership_type WHEN 'home' THEN 0 ELSE 1 END,
          ucm.display_order ASC`,
      [userId],
    );

    return Response.json({ memberships });
  } catch (error) {
    console.error("Memberships GET error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

// ── POST ──────────────────────────────────────────────────────────────────────
export async function POST(request) {
  const userId = await getSessionUserId(request);
  const {
    clubId,
    hlClubId,
    clubName,
    membershipType = "additional",
    visibility = "private",
    joinedYear,
  } = await request.json();

  if (!clubName?.trim() && !hlClubId?.trim() && !clubId)
    return Response.json({ error: "clubName or hlClubId required" }, { status: 400 });
  if (!["home", "additional"].includes(membershipType))
    return Response.json({ error: "Invalid membershipType" }, { status: 400 });
  if (!["public", "friends", "private"].includes(visibility))
    return Response.json({ error: "Invalid visibility" }, { status: 400 });

  try {
    // Resolve canonical hl_club_id, representative club_id (course id), and club_name (Addition E)
    let resolvedHlClubId = typeof hlClubId === "string" ? hlClubId.trim() || null : null;
    let resolvedClubId = clubId ? Number(clubId) : null;
    let resolvedClubName = typeof clubName === "string" ? clubName.trim() : "";

    if (resolvedHlClubId) {
      const [match] = await sql(
        `SELECT id, hl_club_id, COALESCE(NULLIF(TRIM(club_name), ''), TRIM(name)) AS club_name
           FROM courses
          WHERE LOWER(TRIM(hl_club_id)) = LOWER($1)
          ORDER BY id ASC
          LIMIT 1`,
        [resolvedHlClubId],
      );
      if (match) {
        resolvedHlClubId = match.hl_club_id;
        resolvedClubId = resolvedClubId || match.id;
        if (match.club_name) resolvedClubName = match.club_name;
      }
    } else if (resolvedClubId) {
      const [match] = await sql(
        `SELECT id, NULLIF(TRIM(COALESCE(hl_club_id, '')), '') AS hl_club_id,
                COALESCE(NULLIF(TRIM(club_name), ''), TRIM(name)) AS club_name
           FROM courses
          WHERE id = $1
          LIMIT 1`,
        [resolvedClubId],
      );
      if (match) {
        if (match.hl_club_id) resolvedHlClubId = match.hl_club_id;
        if (match.club_name) resolvedClubName = match.club_name;
      }
    }

    if (!resolvedClubName)
      return Response.json({ error: "clubName required" }, { status: 400 });

    // Home club uniqueness: only one home club per user
    if (membershipType === "home") {
      const existing = await sql(
        `SELECT id FROM user_club_memberships WHERE user_id=$1 AND membership_type='home'`,
        [userId],
      );
      if (existing.length) {
        return Response.json(
          {
            error:
              "You already have a home club. Remove it first or update it.",
          },
          { status: 409 },
        );
      }
    }

    // Duplicate club check — keyed by hl_club_id when available (Addition E),
    // preventing a user from adding two courses of the same club!
    const dup = resolvedHlClubId
      ? await sql(
          `SELECT id FROM user_club_memberships
            WHERE user_id = $1
              AND (
                LOWER(TRIM(COALESCE(hl_club_id, ''))) = LOWER($2)
                OR (hl_club_id IS NULL AND LOWER(TRIM(club_name)) = LOWER($3))
              )`,
          [userId, resolvedHlClubId, resolvedClubName],
        )
      : await sql(
          `SELECT id FROM user_club_memberships WHERE user_id=$1 AND LOWER(TRIM(club_name))=LOWER($2)`,
          [userId, resolvedClubName],
        );
    if (dup.length)
      return Response.json(
        { error: "That club is already in your memberships." },
        { status: 409 },
      );

    // Next display_order for additional clubs
    const orderRow = await sql(
      `SELECT COALESCE(MAX(display_order), -1) + 1 AS next_order FROM user_club_memberships WHERE user_id=$1 AND membership_type='additional'`,
      [userId],
    );
    const nextOrder =
      membershipType === "home" ? 0 : (orderRow[0]?.next_order ?? 0);

    const result = await sql(
      `INSERT INTO user_club_memberships (user_id, club_id, hl_club_id, club_name, membership_type, display_order, visibility, joined_year)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        userId,
        resolvedClubId || null,
        resolvedHlClubId,
        resolvedClubName,
        membershipType,
        nextOrder,
        visibility,
        joinedYear || null,
      ],
    );

    // Mirror home club (including hl_club_id) to users table
    if (membershipType === "home") {
      await sql(
        `UPDATE users SET home_club_name=$1, home_club_id=$2, home_hl_club_id=$3 WHERE id=$4`,
        [resolvedClubName, resolvedClubId || null, resolvedHlClubId, userId],
      );
    }

    return Response.json({ success: true, membership: result[0] });
  } catch (error) {
    console.error("Memberships POST error:", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

// ── PUT ───────────────────────────────────────────────────────────────────────
// Body: { membershipId, visibility?, joinedYear?, displayOrder?, reorder? }
// reorder: array of { id, display_order } for bulk reorder
export async function PUT(request) {
  const userId = await getSessionUserId(request);
  const body = await request.json();

  try {
    // Bulk reorder
    if (body.reorder && Array.isArray(body.reorder)) {
      for (const { id, display_order } of body.reorder) {
        await sql(
          `UPDATE user_club_memberships SET display_order=$1, updated_at=NOW() WHERE id=$2 AND user_id=$3`,
          [display_order, id, userId],
        );
      }
      return Response.json({ success: true });
    }

    // Single update
    const { membershipId, visibility, joinedYear } = body;
    if (!membershipId)
      return Response.json({ error: "membershipId required" }, { status: 400 });

    // Verify ownership
    const owned = await sql(
      `SELECT id, membership_type, club_name FROM user_club_memberships WHERE id=$1 AND user_id=$2`,
      [membershipId, userId],
    );
    if (!owned.length)
      return Response.json({ error: "Membership not found" }, { status: 404 });

    const setClauses = [];
    const vals = [];
    let i = 1;
    if (visibility !== undefined) {
      setClauses.push(`visibility=$${i++}`);
      vals.push(visibility);
    }
    if (joinedYear !== undefined) {
      setClauses.push(`joined_year=$${i++}`);
      vals.push(joinedYear);
    }
    if (!setClauses.length)
      return Response.json({ error: "Nothing to update" }, { status: 400 });
    setClauses.push(`updated_at=NOW()`);
    vals.push(membershipId, userId);

    await sql(
      `UPDATE user_club_memberships SET ${setClauses.join(",")} WHERE id=$${i++} AND user_id=$${i}`,
      vals,
    );

    return Response.json({ success: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}

// ── DELETE ────────────────────────────────────────────────────────────────────
export async function DELETE(request) {
  const userId = await getSessionUserId(request);
  const { membershipId } = await request.json();
  if (!membershipId)
    return Response.json({ error: "membershipId required" }, { status: 400 });

  try {
    const owned = await sql(
      `SELECT id, membership_type, club_name FROM user_club_memberships WHERE id=$1 AND user_id=$2`,
      [membershipId, userId],
    );
    if (!owned.length)
      return Response.json({ error: "Membership not found" }, { status: 404 });

    await sql(`DELETE FROM user_club_memberships WHERE id=$1 AND user_id=$2`, [
      membershipId,
      userId,
    ]);

    // If home club removed, clear from users table too
    if (owned[0].membership_type === "home") {
      await sql(
        `UPDATE users SET home_club_name=NULL, home_club_id=NULL, home_hl_club_id=NULL WHERE id=$1`,
        [userId],
      );
    }

    return Response.json({ success: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
