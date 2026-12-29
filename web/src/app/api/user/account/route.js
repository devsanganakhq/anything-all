/**
 * DELETE /api/user/account
 *
 * Permanently deletes the authenticated user's account and associated data.
 * Required for App Store Guideline 5.1.1(v) — account deletion in the app.
 *
 * Flow:
 *   1. Resolve session → users.id + email
 *   2. Null optional FKs that point at this user from other rows
 *   3. Delete the user's app data (posts, memberships, social, etc.)
 *   4. Delete communities they created (cascades community content)
 *   5. Delete the users row
 *   6. Delete auth_users / sessions / accounts / verification tokens
 *   7. Delete password_reset_tokens for the email
 *
 * The client should call signOut() after a successful response.
 */

import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";

export async function DELETE(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch (err) {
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
    if (err.code === "PROFILE_NOT_FOUND") {
      return Response.json(
        { error: "not_found", message: "User profile not found." },
        { status: 404 },
      );
    }
    return Response.json(
      { error: "auth_error", message: "Authentication error." },
      { status: 500 },
    );
  }

  try {
    const userRows = await sql(
      `SELECT id, email FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );

    if (!userRows.length) {
      return Response.json(
        { error: "not_found", message: "User profile not found." },
        { status: 404 },
      );
    }

    const email = userRows[0].email;

    // Resolve ALL matching auth UUIDs (in case legacy case-insensitive duplicates exist)
    const authRows = await sql(
      `SELECT id FROM auth_users WHERE LOWER(TRIM(email)) = LOWER(TRIM($1))`,
      [email],
    );
    const authUserIds = authRows.map((r) => r.id).filter(Boolean);

    const hasRoundTags = Boolean(
      (await sql(`SELECT to_regclass('public.course_round_tags') AS t`))[0]?.t,
    );

    const affected = await sql(
      hasRoundTags
        ? `SELECT course_id FROM course_rounds WHERE user_id=$1
           UNION SELECT r.course_id FROM course_round_tags t JOIN course_rounds r ON r.id = t.round_id WHERE t.tagged_user_id=$1 AND t.status='accepted'
           UNION SELECT course_id FROM course_reviews WHERE user_id=$1
           UNION SELECT course_id FROM wishlist WHERE user_id=$1`
        : `SELECT course_id FROM course_rounds WHERE user_id=$1
           UNION SELECT course_id FROM course_reviews WHERE user_id=$1
           UNION SELECT course_id FROM wishlist WHERE user_id=$1`,
      [userId],
    );
    const queries = [];
    // ── Null out optional FKs pointing at this user ─────────────────────────
    queries.push(
      sql(`UPDATE users SET suspended_by = NULL WHERE suspended_by = $1`, [
        userId,
      ]),
    );
    queries.push(
      sql(
        `UPDATE notifications SET from_user_id = NULL WHERE from_user_id = $1`,
        [userId],
      ),
    );
    queries.push(
      sql(
        `UPDATE community_join_requests SET reviewed_by = NULL WHERE reviewed_by = $1`,
        [userId],
      ),
    );
    queries.push(
      sql(
        `UPDATE community_chat_messages SET deleted_by = NULL WHERE deleted_by = $1`,
        [userId],
      ),
    );
    queries.push(
      sql(
        `UPDATE community_reports SET reported_user_id = NULL WHERE reported_user_id = $1`,
        [userId],
      ),
    );
    queries.push(
      sql(
        `UPDATE course_photos SET approved_by = NULL WHERE approved_by = $1`,
        [userId],
      ),
    );
    queries.push(
      sql(
        `UPDATE course_photos SET rejected_by = NULL WHERE rejected_by = $1`,
        [userId],
      ),
    );
    // admin_audit_log rows that mention this user are preserved intact:
    // the table is strictly append-only (PostgreSQL trigger
    // trg_admin_audit_log_immutable), and moderation history must survive
    // user deletion for compliance. admin_user_id/target_user_id are nullable
    // FK-free columns, so a deleted users.id leaves the audit row readable.
    queries.push(
      sql(
        `DELETE FROM moderation_notes WHERE target_user_id = $1 OR admin_user_id = $1`,
        [userId],
      ),
    );

    // ── Notifications & social ──────────────────────────────────────────────
    queries.push(sql(`DELETE FROM notifications WHERE user_id = $1`, [userId]));
    queries.push(
      sql(`DELETE FROM friendships WHERE user_id = $1 OR friend_id = $1`, [
        userId,
      ]),
    );
    queries.push(
      sql(
        `DELETE FROM follows
       WHERE follower_id = $1
          OR (followee_type = 'user' AND followee_id = $1)`,
        [userId],
      ),
    );

    // ── Activity (likes/comments first, then own activity rows) ─────────────
    queries.push(
      sql(`DELETE FROM activity_likes WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM activity_comments WHERE user_id = $1`, [userId]),
    );
    // Clear activity FKs that block deleting photos / played courses
    queries.push(
      sql(`UPDATE activity_feed SET photo_id = NULL WHERE user_id = $1`, [
        userId,
      ]),
    );
    queries.push(
      sql(`UPDATE activity_feed SET review_id = NULL WHERE user_id = $1`, [
        userId,
      ]),
    );
    queries.push(
      sql(
        `DELETE FROM notifications WHERE activity_id IN (SELECT id FROM activity_feed WHERE user_id = $1)`,
        [userId],
      ),
    );
    queries.push(sql(`DELETE FROM activity_feed WHERE user_id = $1`, [userId]));

    // ── Feed ────────────────────────────────────────────────────────────────
    queries.push(
      sql(`DELETE FROM feed_reactions WHERE user_id = $1`, [userId]),
    );
    queries.push(sql(`DELETE FROM feed_comments WHERE user_id = $1`, [userId]));
    queries.push(
      sql(`DELETE FROM feed_hidden_posts WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM feed_post_reports WHERE reporter_id = $1`, [userId]),
    );
    // Deleting feed_posts cascades media / reactions / comments / reports / hidden
    queries.push(sql(`DELETE FROM feed_posts WHERE author_id = $1`, [userId]));

    // ── Communities (owned communities deleted last among community data) ───
    // Other members' rows that point at this user's communities or posts have
    // no ON DELETE CASCADE and would otherwise block the whole deletion
    // (members' alerts, community feed/activity rows, reports). Clear them
    // first, children before parents.
    const ownedCommunities = `SELECT id FROM communities WHERE created_by = $1`;
    const affectedPosts = `SELECT id FROM community_posts WHERE user_id = $1 OR community_id IN (${ownedCommunities})`;
    queries.push(
      sql(
        `DELETE FROM community_reports WHERE community_id IN (${ownedCommunities}) OR post_id IN (${affectedPosts})`,
        [userId],
      ),
    );
    queries.push(
      sql(
        `DELETE FROM notifications WHERE community_id IN (${ownedCommunities}) OR community_post_id IN (${affectedPosts})
           OR activity_id IN (SELECT id FROM activity_feed WHERE community_id IN (${ownedCommunities}))`,
        [userId],
      ),
    );
    queries.push(
      sql(`DELETE FROM activity_feed WHERE community_id IN (${ownedCommunities})`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM feed_posts WHERE community_id IN (${ownedCommunities})`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM community_reports WHERE reporter_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM community_reactions WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM community_post_comments WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM community_chat_messages WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM community_posts WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(
        `DELETE FROM community_invites WHERE inviter_id = $1 OR invitee_id = $1`,
        [userId],
      ),
    );
    queries.push(
      sql(`DELETE FROM community_join_requests WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM community_members WHERE user_id = $1`, [userId]),
    );
    // Communities they created — CASCADE removes members/posts/etc.
    queries.push(
      sql(`DELETE FROM communities WHERE created_by = $1`, [userId]),
    );

    // ── Photos ──────────────────────────────────────────────────────────────
    queries.push(
      sql(`DELETE FROM course_photo_likes WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM course_photo_reports WHERE reported_by_user_id = $1`, [
        userId,
      ]),
    );
    // Null activity refs to this user's member photos
    queries.push(
      sql(
        `UPDATE activity_feed SET photo_id = NULL
       WHERE photo_id IN (SELECT id FROM member_photos WHERE user_id = $1)`,
        [userId],
      ),
    );
    queries.push(
      sql(`UPDATE course_photos SET review_id = NULL WHERE user_id = $1`, [
        userId,
      ]),
    );
    queries.push(sql(`DELETE FROM course_photos WHERE user_id = $1`, [userId]));
    queries.push(sql(`DELETE FROM member_photos WHERE user_id = $1`, [userId]));

    // ── Passport / profile data ─────────────────────────────────────────────
    queries.push(
      sql(`DELETE FROM user_achievements WHERE user_id = $1`, [userId]),
    );
    queries.push(
      sql(`DELETE FROM user_club_memberships WHERE user_id = $1`, [userId]),
    );
    queries.push(sql(`DELETE FROM wishlist WHERE user_id = $1`, [userId]));
    queries.push(
      sql(
        `UPDATE activity_feed SET review_id = NULL
       WHERE review_id IN (SELECT id FROM played_courses WHERE user_id = $1)`,
        [userId],
      ),
    );
    queries.push(
      sql(`DELETE FROM played_courses WHERE user_id = $1`, [userId]),
    );

    // ── App user row ────────────────────────────────────────────────────────
    queries.push(sql(`DELETE FROM users WHERE id = $1`, [userId]));

    // ── Auth + password reset ───────────────────────────────────────────────
    queries.push(
      sql(
        `DELETE FROM password_reset_tokens WHERE LOWER(TRIM(email)) = LOWER(TRIM($1))`,
        [email],
      ),
    );
    queries.push(
      sql(
        `DELETE FROM auth_verification_token WHERE LOWER(TRIM(identifier)) = LOWER(TRIM($1))`,
        [email],
      ),
    );

    if (authUserIds.length > 0) {
      // Order: sessions/accounts first (adapter does users first; ON DELETE CASCADE also works)
      queries.push(
        sql(`DELETE FROM auth_sessions WHERE "userId"::text = ANY($1::text[])`, [
          authUserIds.map(String),
        ]),
      );
      queries.push(
        sql(`DELETE FROM auth_accounts WHERE "userId"::text = ANY($1::text[])`, [
          authUserIds.map(String),
        ]),
      );
      queries.push(
        sql(`DELETE FROM auth_users WHERE id::text = ANY($1::text[])`, [
          authUserIds.map(String),
        ]),
      );
    }

    queries.push(
      sql(
        hasRoundTags
          ? `UPDATE courses c SET
              played_count=(
                (SELECT COUNT(*) FROM course_rounds WHERE course_id=c.id) +
                (SELECT COUNT(*) FROM course_round_tags t JOIN course_rounds r ON r.id = t.round_id WHERE r.course_id=c.id AND t.status='accepted')
              ),
              community_rating=(SELECT AVG(rating) FROM course_reviews WHERE course_id=c.id AND deleted_at IS NULL),
              wishlist_count=(SELECT COUNT(*) FROM wishlist WHERE course_id=c.id) WHERE c.id=ANY($1::int[])`
          : `UPDATE courses c SET
              played_count=(SELECT COUNT(*) FROM course_rounds WHERE course_id=c.id),
              community_rating=(SELECT AVG(rating) FROM course_reviews WHERE course_id=c.id AND deleted_at IS NULL),
              wishlist_count=(SELECT COUNT(*) FROM wishlist WHERE course_id=c.id) WHERE c.id=ANY($1::int[])`,
        [affected.map((c) => c.course_id)],
      ),
    );
    await sql.transaction(queries);

    return Response.json({
      success: true,
      message: "Your account has been permanently deleted.",
    });
  } catch (error) {
    console.error("[DELETE /api/user/account]", {
      userId,
      pgCode: error.code,
      message: error.message,
    });
    return Response.json(
      {
        error: "server_error",
        message:
          "Unable to delete your account due to a server error. Please try again or contact support.",
      },
      { status: 500 },
    );
  }
}
