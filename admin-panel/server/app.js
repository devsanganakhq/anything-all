import { Hono } from "hono";
import { parseEncryptionKey } from "./security/crypto.js";
import { csrfMiddleware, requireAdmin, securityHeadersMiddleware } from "./security/session.js";
import { createAuthRoutes } from "./routes/auth.js";
import { createTeamRoutes } from "./routes/team.js";
import { createAuditRoutes } from "./routes/audit.js";
import { createCoursesRoutes } from "./routes/courses.js";
import { createListsRoutes } from "./routes/lists.js";
import { createModerationRoutes } from "./routes/moderation.js";
import { createReportsRoutes } from "./routes/reports.js";
import { createPeopleRoutes } from "./routes/people.js";
import { createClaimsRoutes } from "./routes/claims.js";
import { createCommunitiesRoutes } from "./routes/communities.js";
import { createBrandingRoutes } from "./routes/branding.js";
import { createUploadRoutes } from "./routes/uploads.js";
import { createExploreGridsRoutes } from "./routes/exploreGrids.js";

/**
 * Factory for the Standalone Heathland Links Admin Panel Hono application.
 * Strictly scoped to the 10 approved screens/workflows (no analytics, overview,
 * announcements, club portal, club payments, or premium controls).
 */
export function createAdminApp({
  sql,
  encryptionKeyHex,
  adminAppUrl = "http://localhost:4100",
  secureCookie = true,
  mailer = null,
  storage = null,
  sendPush,
}) {
  const encryptionKey = parseEncryptionKey(encryptionKeyHex);
  const app = new Hono();

  app.use("*", securityHeadersMiddleware());
  app.use("*", csrfMiddleware(adminAppUrl));

  // Unauthenticated liveness probe (never returns DB data or secrets)
  app.get("/api/health", (c) => c.json({ ok: true, service: "heathland-links-admin" }));

  // Lightweight sidebar badge counts ONLY (Reports, Moderation, Claims) — NOT an analytics dashboard
  app.get("/api/counts", requireAdmin(sql), async (c) => {
    const [reportsRow] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM user_reports WHERE status IN ('open', 'in_review')`,
    );
    const [feedMod] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM feed_post_reports WHERE status = 'open'`,
    );
    const [commMod] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM community_reports WHERE status = 'open'`,
    );
    const [revMod] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM course_review_reports WHERE status = 'open'`,
    );
    const [photoMod] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM course_photo_reports WHERE status = 'open'`,
    );
    let commentModCount = 0;
    const [hasCommentReports] = await sql(
      `SELECT to_regclass('public.comment_reports') IS NOT NULL AS exists`,
    );
    if (hasCommentReports?.exists) {
      const [commentMod] = await sql(
        `SELECT COUNT(*)::int AS cnt FROM comment_reports WHERE status = 'open'`,
      );
      commentModCount = commentMod?.cnt || 0;
    }
    let profileModCount = 0;
    const [hasProfileReports] = await sql(
      `SELECT to_regclass('public.user_profile_reports') IS NOT NULL AS exists`,
    );
    if (hasProfileReports?.exists) {
      const [profileMod] = await sql(
        `SELECT COUNT(*)::int AS cnt FROM user_profile_reports WHERE status = 'open'`,
      );
      profileModCount = profileMod?.cnt || 0;
    }
    const [claimsRow] = await sql(
      `SELECT COUNT(*)::int AS cnt FROM club_claims WHERE status IN ('pending', 'under_review')`,
    );

    return c.json({
      reportsOpen: reportsRow.cnt,
      moderationOpen:
        feedMod.cnt + commMod.cnt + revMod.cnt + photoMod.cnt + commentModCount + profileModCount,
      claimsPending: claimsRow.cnt,
    });
  });

  app.route("/api/auth", createAuthRoutes({ sql, encryptionKey, secureCookie }));
  app.route("/api/admins", createTeamRoutes({ sql, adminAppUrl, mailer }));
  app.route("/api/courses", createCoursesRoutes({ sql, storage }));
  app.route("/api/lists", createListsRoutes({ sql }));
  app.route("/api/moderation", createModerationRoutes({ sql }));
  app.route("/api/reports", createReportsRoutes({ sql, sendPush }));
  app.route("/api/users", createPeopleRoutes({ sql, mailer }));
  app.route("/api/club-claims", createClaimsRoutes({ sql }));
  app.route("/api/audit-log", createAuditRoutes({ sql }));
  app.route("/api/communities", createCommunitiesRoutes({ sql }));
  app.route("/api/branding", createBrandingRoutes({ sql }));
  app.route("/api/uploads", createUploadRoutes({ sql, storage }));
  app.route("/api/explore-grids", createExploreGridsRoutes({ sql }));

  app.notFound((c) => {
    if (c.req.path.startsWith("/api/")) {
      return c.json({ error: "NOT_FOUND", message: "API endpoint not found." }, 404);
    }
    return c.text("Not Found", 404);
  });

  app.onError((err, c) => {
    console.error("[admin-api-error]", err?.message || err);
    return c.json(
      { error: "INTERNAL_ERROR", message: "An unexpected internal error occurred." },
      500,
    );
  });

  return app;
}
