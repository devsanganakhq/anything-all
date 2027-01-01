import { Hono } from "hono";
import heicConvert from "heic-convert";
import { getClientIp, getUserAgent, requireAdmin } from "../security/session.js";
import { writeAuditLog } from "../security/audit.js";
import { formatAdminCourseLabel } from "../utils/formatCourse.js";
import { csvDownload, toCsv } from "../utils/csv.js";

const ALLOWED_MEDIA_HOST_RE = /^assests-heathland\.s3\.[a-z0-9-]+\.amazonaws\.com$|^assets-heathland\.s3\.[a-z0-9-]+\.amazonaws\.com$/i;
const SAFE_RASTER_MIME_RE = /^image\/(jpeg|jpg|png|webp|gif)\b/i;

function isAllowedMediaHost(hostname) {
  if (ALLOWED_MEDIA_HOST_RE.test(hostname)) return true;
  if (process.env.S3_PUBLIC_BASE_URL) {
    try {
      const configured = new URL(process.env.S3_PUBLIC_BASE_URL).hostname;
      if (configured && hostname.toLowerCase() === configured.toLowerCase()) return true;
    } catch {}
  }
  return false;
}

function isHeicBuffer(buf) {
  if (!buf || buf.length < 12) return false;
  const ftyp = buf.subarray(4, 8).toString("ascii");
  if (ftyp !== "ftyp") return false;
  const brand = buf.subarray(8, 12).toString("ascii").toLowerCase();
  return ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heim", "heis"].includes(brand);
}

/**
 * Unified Moderation Queue (/api/moderation/*)
 * Handles reported Feed Posts, Community Posts, Course Reviews, Course Photos,
 * Comments, and User Profiles, plus an authenticated HEIC->JPEG media proxy.
 */
export function createModerationRoutes({ sql }) {
  const app = new Hono();
  app.use("*", requireAdmin(sql));

  // GET /api/moderation/media-proxy?url=...
  // Converts iOS .heic/.heif uploads from Heathland S3 into browser-safe JPEG.
  app.get("/media-proxy", async (c) => {
    const rawUrl = String(c.req.query("url") || "").trim();
    if (!rawUrl) {
      return c.json({ error: "INVALID_URL", message: "url query param required." }, 400);
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return c.json({ error: "INVALID_URL", message: "Malformed image URL." }, 400);
    }
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      !isAllowedMediaHost(parsed.hostname)
    ) {
      return c.json({ error: "FORBIDDEN_HOST", message: "Host is not in the Heathland media allowlist." }, 403);
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const upstream = await fetch(parsed.toString(), {
        signal: controller.signal,
        redirect: "error",
      }).finally(() => clearTimeout(timer));
      if (!upstream.ok) {
        return c.json({ error: "UPSTREAM_ERROR", status: upstream.status }, 502);
      }
      const declaredLen = Number(upstream.headers.get("content-length") || 0);
      if (declaredLen > 15 * 1024 * 1024) {
        return c.json({ error: "IMAGE_TOO_LARGE" }, 413);
      }
      const arr = await upstream.arrayBuffer();
      if (arr.byteLength > 15 * 1024 * 1024) {
        return c.json({ error: "IMAGE_TOO_LARGE" }, 413);
      }
      const buf = Buffer.from(arr);
      const contentType = String(upstream.headers.get("content-type") || "").toLowerCase();
      const looksHeic =
        /\.(heic|heif)(\?|#|$)/i.test(parsed.pathname) ||
        contentType.includes("heic") ||
        contentType.includes("heif") ||
        isHeicBuffer(buf);

      if (looksHeic) {
        const jpegBuf = await heicConvert({
          buffer: buf,
          format: "JPEG",
          quality: 0.85,
        });
        return new Response(jpegBuf, {
          status: 200,
          headers: {
            "Content-Type": "image/jpeg",
            "Cache-Control": "private, max-age=3600",
          },
        });
      }

      const safeType = SAFE_RASTER_MIME_RE.test(contentType)
        ? contentType.split(";")[0].trim()
        : "application/octet-stream";
      return new Response(buf, {
        status: 200,
        headers: {
          "Content-Type": safeType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=3600",
        },
      });
    } catch (err) {
      console.error("[media-proxy]", err?.message || err);
      return c.json({ error: "MEDIA_PROXY_FAILED", message: "Unable to load or convert image." }, 502);
    }
  });

  // The queue the list and its CSV export share.
  const loadQueue = async (c) => {
    const status = String(c.req.query("status") || "open").toLowerCase();
    const type = String(c.req.query("type") || "all").toLowerCase();
    const q = String(c.req.query("q") || "").trim().toLowerCase();

    const statusCond = (col) => {
      if (status === "open") return `${col} = 'open'`;
      if (status === "resolved") return `${col} <> 'open'`;
      return "TRUE";
    };

    const cpCols = new Set(
      (
        await sql(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'course_photos'`,
        )
      ).map((r) => r.column_name),
    );
    const hasReviewLinkCol = cpCols.has("course_review_id");
    const hasRoundLinkCol = cpCols.has("round_id");
    const feedPhotoFallbackSql = hasReviewLinkCol
      ? `(SELECT json_agg(COALESCE(cp.image_url, cp.thumbnail_url) ORDER BY cp.uploaded_at DESC)
            FROM course_photos cp
           WHERE cp.user_id = fp.author_id
             AND cp.course_id = fp.course_id
             AND cp.deleted_at IS NULL
             AND (
               (fp.metadata ? 'course_review_id' AND cp.course_review_id = (fp.metadata->>'course_review_id')::int)
               ${hasRoundLinkCol ? "OR (fp.metadata ? 'round_id' AND cp.round_id = (fp.metadata->>'round_id')::int)" : ""}
             ))`
      : `NULL::json`;
    const reviewPhotosSql = hasReviewLinkCol
      ? `COALESCE(
          (SELECT json_agg(COALESCE(cp.image_url, cp.thumbnail_url) ORDER BY cp.uploaded_at, cp.id)
             FROM course_photos cp
            WHERE cp.course_review_id = rv.id AND cp.deleted_at IS NULL),
          '[]'::json
        )`
      : `'[]'::json`;

    const items = [];

    if (type === "all" || type === "post") {
      const feedReports = await sql(
        `SELECT r.id AS report_id, r.post_id, r.reason, r.details, r.status,
                r.resolution_note, r.reviewed_at, r.created_at,
                fp.caption, fp.post_type, fp.metadata, fp.deleted_at, fp.created_at AS content_created_at,
                cr.rating AS review_rating, cr.review_text AS linked_review_text,
                COALESCE(
                  (SELECT json_agg(m.media_url ORDER BY m.display_order) FROM feed_post_media m WHERE m.post_id = fp.id AND m.media_type = 'photo'),
                  ${feedPhotoFallbackSql},
                  '[]'::json
                ) AS media_urls,
                author.id AS author_id, author.email AS author_email,
                TRIM(COALESCE(author.first_name,'') || ' ' || COALESCE(author.last_name,'')) AS author_name,
                rep.email AS reporter_email,
                TRIM(COALESCE(rep.first_name,'') || ' ' || COALESCE(rep.last_name,'')) AS reporter_name,
                c.club_name, c.name AS course_name, c.city, c.county, c.country,
                comm.name AS community_name
         FROM feed_post_reports r
         JOIN feed_posts fp ON fp.id = r.post_id
         LEFT JOIN course_reviews cr ON fp.metadata ? 'course_review_id' AND cr.id = (fp.metadata->>'course_review_id')::int
         LEFT JOIN users author ON author.id = fp.author_id
         LEFT JOIN users rep ON rep.id = r.reporter_id
         LEFT JOIN courses c ON c.id = fp.course_id
         LEFT JOIN communities comm ON comm.id = fp.community_id
         WHERE ${statusCond("r.status")}
         ORDER BY r.created_at DESC
         LIMIT 5000`,
      );
      for (const r of feedReports) {
        const mediaUrls = (Array.isArray(r.media_urls) ? r.media_urls : []).filter(Boolean);
        const text =
          r.caption ||
          r.linked_review_text ||
          (r.metadata && typeof r.metadata === "object" ? r.metadata.review_text || r.metadata.title : null) ||
          (mediaUrls.length ? "(Photo post — no caption)" : "(No caption)");
        items.push({
          queue_key: `feed_post:${r.report_id}`,
          kind: "feed_post",
          category: "post",
          post_type: r.post_type,
          report_id: r.report_id,
          target_id: r.post_id,
          status: r.status,
          reason: r.reason,
          details: r.details,
          resolution_note: r.resolution_note,
          reviewed_at: r.reviewed_at,
          created_at: r.created_at,
          content_title:
            r.metadata && typeof r.metadata === "object" && r.metadata.title
              ? r.metadata.title
              : null,
          content_text: text,
          rating: r.review_rating != null ? Number(r.review_rating) : null,
          image_url: mediaUrls[0] || null,
          media_urls: mediaUrls,
          content_removed: Boolean(r.deleted_at),
          author_id: r.author_id,
          author_name: r.author_name || r.author_email || "Member",
          author_email: r.author_email,
          reporter_name: r.reporter_name || r.reporter_email || "Member",
          reporter_email: r.reporter_email || null,
          community_name: r.community_name || null,
          course_label: r.course_name
            ? formatAdminCourseLabel({
                club_name: r.club_name,
                name: r.course_name,
                city: r.city,
                county: r.county,
                country: r.country,
              })
            : null,
        });
      }

      const commReports = await sql(
        `SELECT r.id AS report_id, r.post_id, r.community_id, r.reason, r.details, r.status,
                r.resolution_note, r.reviewed_at, r.created_at,
                cp.title, cp.body, cp.photo_urls, cp.is_deleted,
                author.id AS author_id, author.email AS author_email,
                TRIM(COALESCE(author.first_name,'') || ' ' || COALESCE(author.last_name,'')) AS author_name,
                rep.email AS reporter_email,
                TRIM(COALESCE(rep.first_name,'') || ' ' || COALESCE(rep.last_name,'')) AS reporter_name,
                comm.name AS community_name
         FROM community_reports r
         LEFT JOIN community_posts cp ON cp.id = r.post_id
         LEFT JOIN users author ON author.id = cp.user_id
         LEFT JOIN users rep ON rep.id = r.reporter_id
         LEFT JOIN communities comm ON comm.id = COALESCE(r.community_id, cp.community_id)
         WHERE ${statusCond("r.status")}
         ORDER BY r.created_at DESC
         LIMIT 5000`,
      );
      for (const r of commReports) {
        const mediaUrls = (Array.isArray(r.photo_urls) ? r.photo_urls : []).filter(Boolean);
        items.push({
          queue_key: `community_post:${r.report_id}`,
          kind: "community_post",
          category: "post",
          report_id: r.report_id,
          target_id: r.post_id,
          status: r.status,
          reason: r.reason,
          details: r.details,
          resolution_note: r.resolution_note,
          reviewed_at: r.reviewed_at,
          created_at: r.created_at,
          content_title: r.title || r.community_name || "Community Post",
          content_text: r.body || (mediaUrls.length ? "(Photo post — no text)" : "(No body text)"),
          image_url: mediaUrls[0] || null,
          media_urls: mediaUrls,
          content_removed: Boolean(r.is_deleted),
          author_id: r.author_id,
          author_name: r.author_name || r.author_email || "Member",
          author_email: r.author_email,
          reporter_name: r.reporter_name || r.reporter_email || "Member",
          reporter_email: r.reporter_email || null,
          community_name: r.community_name,
        });
      }
    }

    if (type === "all" || type === "review") {
      const reviewReports = await sql(
        `SELECT r.id AS report_id, r.review_id, r.reason, r.details, r.status,
                r.resolution_note, r.reviewed_at, r.created_at,
                rv.rating, rv.review_text, rv.deleted_at, rv.course_id,
                ${reviewPhotosSql} AS photo_urls,
                author.id AS author_id, author.email AS author_email,
                TRIM(COALESCE(author.first_name,'') || ' ' || COALESCE(author.last_name,'')) AS author_name,
                rep.email AS reporter_email,
                TRIM(COALESCE(rep.first_name,'') || ' ' || COALESCE(rep.last_name,'')) AS reporter_name,
                c.club_name, c.name AS course_name, c.city, c.county, c.country
         FROM course_review_reports r
         JOIN course_reviews rv ON rv.id = r.review_id
         LEFT JOIN users author ON author.id = rv.user_id
         LEFT JOIN users rep ON rep.id = r.reporter_id
         LEFT JOIN courses c ON c.id = rv.course_id
         WHERE ${statusCond("r.status")}
         ORDER BY r.created_at DESC
         LIMIT 5000`,
      );
      for (const r of reviewReports) {
        const mediaUrls = (Array.isArray(r.photo_urls) ? r.photo_urls : []).filter(Boolean);
        items.push({
          queue_key: `review:${r.report_id}`,
          kind: "review",
          category: "review",
          report_id: r.report_id,
          target_id: r.review_id,
          course_id: r.course_id,
          status: r.status,
          reason: r.reason,
          details: r.details,
          resolution_note: r.resolution_note,
          reviewed_at: r.reviewed_at,
          created_at: r.created_at,
          rating: r.rating != null ? Number(r.rating) : null,
          content_text: r.review_text || "(Rating only)",
          image_url: mediaUrls[0] || null,
          media_urls: mediaUrls,
          content_removed: Boolean(r.deleted_at),
          author_id: r.author_id,
          author_name: r.author_name || r.author_email || "Member",
          author_email: r.author_email,
          reporter_name: r.reporter_name || r.reporter_email || "Member",
          reporter_email: r.reporter_email || null,
          course_label: formatAdminCourseLabel({
            club_name: r.club_name,
            name: r.course_name,
            city: r.city,
            county: r.county,
            country: r.country,
          }),
        });
      }
    }

    if (type === "all" || type === "photo") {
      const photoReports = await sql(
        `SELECT r.id AS report_id, r.photo_id, r.reason, r.details, r.status,
                r.resolution_note, r.reviewed_at, r.created_at,
                p.image_url, p.caption, p.moderation_status, p.deleted_at, p.course_id,
                author.id AS author_id, author.email AS author_email,
                TRIM(COALESCE(author.first_name,'') || ' ' || COALESCE(author.last_name,'')) AS author_name,
                rep.email AS reporter_email,
                TRIM(COALESCE(rep.first_name,'') || ' ' || COALESCE(rep.last_name,'')) AS reporter_name,
                c.club_name, c.name AS course_name, c.city, c.county, c.country
         FROM course_photo_reports r
         JOIN course_photos p ON p.id = r.photo_id
         LEFT JOIN users author ON author.id = p.user_id
         LEFT JOIN users rep ON rep.id = r.reported_by_user_id
         LEFT JOIN courses c ON c.id = p.course_id
         WHERE ${statusCond("r.status")}
         ORDER BY r.created_at DESC
         LIMIT 5000`,
      );
      for (const r of photoReports) {
        items.push({
          queue_key: `photo:${r.report_id}`,
          kind: "photo",
          category: "photo",
          report_id: r.report_id,
          target_id: r.photo_id,
          course_id: r.course_id,
          status: r.status,
          reason: r.reason,
          details: r.details,
          resolution_note: r.resolution_note,
          reviewed_at: r.reviewed_at,
          created_at: r.created_at,
          image_url: r.image_url,
          media_urls: r.image_url ? [r.image_url] : [],
          content_text: r.caption || "(No caption)",
          moderation_status: r.moderation_status,
          content_removed: Boolean(r.deleted_at) || r.moderation_status === "rejected",
          author_id: r.author_id,
          author_name: r.author_name || r.author_email || "Member",
          author_email: r.author_email,
          reporter_name: r.reporter_name || r.reporter_email || "Member",
          reporter_email: r.reporter_email || null,
          course_label: formatAdminCourseLabel({
            club_name: r.club_name,
            name: r.course_name,
            city: r.city,
            county: r.county,
            country: r.country,
          }),
        });
      }
    }

    if (type === "all" || type === "comment") {
      const [hasCommentReports] = await sql(
        `SELECT to_regclass('public.comment_reports') IS NOT NULL AS exists`,
      );
      if (hasCommentReports?.exists) {
        const commentReports = await sql(
          `SELECT r.id AS report_id, r.comment_table, r.comment_id, r.reason, r.details, r.status,
                  r.resolution_note, r.reviewed_at, r.created_at,
                  COALESCE(fc.comment_text, cpc.comment_text, ac.comment_text) AS comment_text,
                  COALESCE(fc.deleted_at, cpc.deleted_at, ac.deleted_at) AS deleted_at,
                  COALESCE(fc.user_id, cpc.user_id, ac.user_id) AS author_id,
                  author.email AS author_email,
                  TRIM(COALESCE(author.first_name,'') || ' ' || COALESCE(author.last_name,'')) AS author_name,
                  rep.email AS reporter_email,
                  TRIM(COALESCE(rep.first_name,'') || ' ' || COALESCE(rep.last_name,'')) AS reporter_name,
                  comm.name AS community_name,
                  c.club_name, c.name AS course_name, c.city, c.county, c.country
           FROM comment_reports r
           LEFT JOIN feed_comments fc ON r.comment_table = 'feed_comments' AND fc.id = r.comment_id
           LEFT JOIN feed_posts fp ON fp.id = fc.post_id
           LEFT JOIN community_post_comments cpc ON r.comment_table = 'community_post_comments' AND cpc.id = r.comment_id
           LEFT JOIN community_posts cp ON cp.id = cpc.post_id
           LEFT JOIN activity_comments ac ON r.comment_table = 'activity_comments' AND ac.id = r.comment_id
           LEFT JOIN activity_feed af ON af.id = ac.activity_id
           LEFT JOIN users author ON author.id = COALESCE(fc.user_id, cpc.user_id, ac.user_id)
           LEFT JOIN users rep ON rep.id = r.reporter_id
           LEFT JOIN communities comm ON comm.id = COALESCE(cp.community_id, fp.community_id, af.community_id)
           LEFT JOIN courses c ON c.id = COALESCE(fp.course_id, cp.course_id, af.course_id)
           WHERE ${statusCond("r.status")}
           ORDER BY r.created_at DESC
           LIMIT 5000`,
        );
        for (const r of commentReports) {
          const sourceLabel =
            r.comment_table === "feed_comments"
              ? "Feed Comment"
              : r.comment_table === "community_post_comments"
                ? "Community Comment"
                : "Activity Comment";
          items.push({
            queue_key: `comment:${r.report_id}`,
            kind: "comment",
            category: "comment",
            comment_table: r.comment_table,
            report_id: r.report_id,
            target_id: r.comment_id,
            status: r.status,
            reason: r.reason,
            details: r.details,
            resolution_note: r.resolution_note,
            reviewed_at: r.reviewed_at,
            created_at: r.created_at,
            content_title: sourceLabel,
            content_text: r.comment_text || "(Deleted comment)",
            content_removed: Boolean(r.deleted_at),
            author_id: r.author_id,
            author_name: r.author_name || r.author_email || "Member",
            author_email: r.author_email,
            reporter_name: r.reporter_name || r.reporter_email || "Member",
            reporter_email: r.reporter_email || null,
            community_name: r.community_name || null,
            course_label: r.course_name
              ? formatAdminCourseLabel({
                  club_name: r.club_name,
                  name: r.course_name,
                  city: r.city,
                  county: r.county,
                  country: r.country,
                })
              : null,
          });
        }
      }
    }

    if (type === "all" || type === "profile") {
      const [hasProfileReports] = await sql(
        `SELECT to_regclass('public.user_profile_reports') IS NOT NULL AS exists`,
      );
      if (hasProfileReports?.exists) {
        const profileReports = await sql(
          `SELECT r.id AS report_id, r.reported_user_id, r.reason, r.details, r.status,
                  r.resolution_note, r.reviewed_at, r.created_at,
                  u.email AS author_email,
                  TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')) AS author_name,
                  u.profile_photo_url, u.bio, u.location, u.is_suspended,
                  rep.email AS reporter_email,
                  TRIM(COALESCE(rep.first_name,'') || ' ' || COALESCE(rep.last_name,'')) AS reporter_name
             FROM user_profile_reports r
             JOIN users u ON u.id = r.reported_user_id
             LEFT JOIN users rep ON rep.id = r.reporter_id
            WHERE ${statusCond("r.status")}
            ORDER BY r.created_at DESC
            LIMIT 5000`,
        );
        for (const r of profileReports) {
          const bioSummary = [r.bio, r.location ? `Location: ${r.location}` : null]
            .filter(Boolean)
            .join("\n");
          items.push({
            queue_key: `user_profile:${r.report_id}`,
            kind: "user_profile",
            category: "profile",
            report_id: r.report_id,
            target_id: r.reported_user_id,
            status: r.status,
            reason: r.reason,
            details: r.details,
            resolution_note: r.resolution_note,
            reviewed_at: r.reviewed_at,
            created_at: r.created_at,
            content_title: `User Profile: ${r.author_name || r.author_email || `User #${r.reported_user_id}`}`,
            content_text: bioSummary || "(No bio or location set on profile)",
            image_url: r.profile_photo_url || null,
            media_urls: r.profile_photo_url ? [r.profile_photo_url] : [],
            content_removed: Boolean(r.is_suspended),
            author_id: r.reported_user_id,
            author_name: r.author_name || r.author_email || "Member",
            author_email: r.author_email,
            reporter_name: r.reporter_name || r.reporter_email || "Member",
            reporter_email: r.reporter_email || null,
          });
        }
      }
    }

    items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const filtered = q
      ? items.filter((item) =>
          [
            item.content_text,
            item.content_title,
            item.reason,
            item.details,
            item.author_name,
            item.author_email,
            item.course_label,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q),
        )
      : items;

    return filtered;
  };

  // GET /api/moderation/export — every queue item matching the current filter.
  app.get("/export", async (c) => {
    const rows = await loadQueue(c);
    await writeAuditLog(sql, {
      admin: c.get("admin"),
      action: "moderation_exported",
      targetType: "moderation",
      newValue: { exported_rows: rows.length },
      ipAddress: getClientIp(c),
      userAgent: getUserAgent(c),
    });
    return csvDownload(
      c,
      "heathland-moderation",
      toCsv(
        ["kind", "status", "reason", "details", "content_text", "author_name", "author_email", "reporter_name", "course_label", "created_at", "reviewed_at", "resolution_note", "content_removed"],
        rows,
      ),
    );
  });

  // GET /api/moderation?status=open|resolved|all&type=all|post|review|photo&q=
  app.get("/", async (c) => {
    const filtered = await loadQueue(c);
    const page = Math.max(1, parseInt(c.req.query("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50", 10) || 50));
    return c.json({
      items: filtered.slice((page - 1) * limit, page * limit),
      total: filtered.length,
      page,
      limit,
    });
  });

  const alreadyHandled = (c) =>
    c.json({ error: "ALREADY_HANDLED", message: "This report has already been handled." }, 409);

  // POST /api/moderation/feed-posts/:reportId/action  { action: 'remove'|'dismiss', note }
  app.post("/feed-posts/:reportId/action", async (c) => {
    const admin = c.get("admin");
    const reportId = Number(c.req.param("reportId"));
    const body = await c.req.json().catch(() => ({}));
    const action = body.action === "remove" ? "remove" : body.action === "dismiss" ? "dismiss" : null;
    const note = String(body.note || "").trim() || null;

    if (!Number.isFinite(reportId) || !action) {
      return c.json({ error: "INVALID_REQUEST", message: "Valid reportId and action (remove|dismiss) required." }, 400);
    }

    const rows = await sql(`SELECT * FROM feed_post_reports WHERE id = $1 LIMIT 1`, [reportId]);
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Report not found." }, 404);
    const report = rows[0];

    const done = await sql.transaction(async (tx) => {
      // Locked so a stale page or second tab cannot act on it again.
      const [current] = await tx(`SELECT status FROM feed_post_reports WHERE id = $1 FOR UPDATE`, [reportId]);
      if (current?.status !== "open") return false;

      const nextStatus = action === "remove" ? "resolved_removed" : "dismissed";
      if (action === "remove") {
        await tx(
          `UPDATE feed_posts
           SET deleted_at = COALESCE(deleted_at, NOW()),
               removed_by_admin_id = $1,
               removal_reason = $2
           WHERE id = $3`,
          [admin.id, note || report.reason, report.post_id],
        );
        await tx(
          `UPDATE feed_post_reports
           SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
           WHERE post_id = $4 AND status = 'open'`,
          [nextStatus, admin.id, note, report.post_id],
        );
      } else {
        await tx(
          `UPDATE feed_post_reports
           SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
           WHERE id = $4`,
          [nextStatus, admin.id, note, reportId],
        );
      }

      await writeAuditLog(tx, {
        admin,
        action: action === "remove" ? "moderation_feed_post_removed" : "moderation_feed_post_dismissed",
        targetType: "feed_post",
        targetId: report.post_id,
        reason: note || report.reason,
        previousValue: { report_id: reportId, status: report.status },
        newValue: { report_id: reportId, status: nextStatus, deleted: action === "remove" },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return true;
    });

    if (!done) return alreadyHandled(c);

    return c.json({ ok: true, action, reportId, postId: report.post_id });
  });

  // POST /api/moderation/community-posts/:reportId/action  { action: 'remove'|'dismiss', note }
  app.post("/community-posts/:reportId/action", async (c) => {
    const admin = c.get("admin");
    const reportId = Number(c.req.param("reportId"));
    const body = await c.req.json().catch(() => ({}));
    const action = body.action === "remove" ? "remove" : body.action === "dismiss" ? "dismiss" : null;
    const note = String(body.note || "").trim() || null;

    if (!Number.isFinite(reportId) || !action) {
      return c.json({ error: "INVALID_REQUEST", message: "Valid reportId and action required." }, 400);
    }

    const rows = await sql(`SELECT * FROM community_reports WHERE id = $1 LIMIT 1`, [reportId]);
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Report not found." }, 404);
    const report = rows[0];

    const done = await sql.transaction(async (tx) => {
      // Locked so a stale page or second tab cannot act on it again.
      const [current] = await tx(`SELECT status FROM community_reports WHERE id = $1 FOR UPDATE`, [reportId]);
      if (current?.status !== "open") return false;

      const nextStatus = action === "remove" ? "resolved_removed" : "dismissed";
      if (action === "remove" && report.post_id) {
        const updated = await tx(
          `UPDATE community_posts
           SET is_deleted = true, updated_at = NOW()
           WHERE id = $1 AND is_deleted = false
           RETURNING community_id`,
          [report.post_id],
        );
        if (updated.length && updated[0].community_id) {
          await tx(
            `UPDATE communities SET post_count = GREATEST(0, COALESCE(post_count, 0) - 1) WHERE id = $1`,
            [updated[0].community_id],
          );
          await tx(
            `UPDATE feed_posts
             SET deleted_at = COALESCE(deleted_at, NOW()),
                 removed_by_admin_id = $1,
                 removal_reason = $2
             WHERE community_id = $3 AND metadata->>'community_post_id' = $4`,
            [admin.id, note || report.reason, updated[0].community_id, String(report.post_id)],
          );
        }
        await tx(
          `UPDATE community_reports
           SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
           WHERE post_id = $4 AND status = 'open'`,
          [nextStatus, admin.id, note, report.post_id],
        );
      } else {
        await tx(
          `UPDATE community_reports
           SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
           WHERE id = $4`,
          [nextStatus, admin.id, note, reportId],
        );
      }
      await writeAuditLog(tx, {
        admin,
        action:
          action === "remove" ? "moderation_community_post_removed" : "moderation_community_post_dismissed",
        targetType: "community_post",
        targetId: report.post_id || report.id,
        reason: note || report.reason,
        previousValue: { report_id: reportId, status: report.status },
        newValue: { report_id: reportId, status: nextStatus, deleted: action === "remove" },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return true;
    });

    if (!done) return alreadyHandled(c);

    return c.json({ ok: true, action, reportId });
  });

  // POST /api/moderation/reviews/:reportId/action  { action: 'remove'|'dismiss', note }
  app.post("/reviews/:reportId/action", async (c) => {
    const admin = c.get("admin");
    const reportId = Number(c.req.param("reportId"));
    const body = await c.req.json().catch(() => ({}));
    const action = body.action === "remove" ? "remove" : body.action === "dismiss" ? "dismiss" : null;
    const note = String(body.note || "").trim() || null;

    if (!Number.isFinite(reportId) || !action) {
      return c.json({ error: "INVALID_REQUEST", message: "Valid reportId and action required." }, 400);
    }

    const rows = await sql(
      `SELECT r.*, rv.course_id FROM course_review_reports r
       JOIN course_reviews rv ON rv.id = r.review_id
       WHERE r.id = $1 LIMIT 1`,
      [reportId],
    );
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Review report not found." }, 404);
    const report = rows[0];

    const done = await sql.transaction(async (tx) => {
      // Locked so a stale page or second tab cannot act on it again.
      const [current] = await tx(`SELECT status FROM course_review_reports WHERE id = $1 FOR UPDATE`, [reportId]);
      if (current?.status !== "open") return false;

      const nextStatus = action === "remove" ? "resolved_removed" : "dismissed";
      if (action === "remove") {
        await tx(
          `UPDATE course_reviews SET deleted_at = COALESCE(deleted_at, NOW()), updated_at = NOW() WHERE id = $1`,
          [report.review_id],
        );
        await tx(
          `UPDATE feed_posts
           SET deleted_at = COALESCE(deleted_at, NOW()),
               removed_by_admin_id = $1,
               removal_reason = $2
           WHERE metadata->>'course_review_id' = $3::text`,
          [admin.id, note || report.reason, String(report.review_id)],
        );
        await tx(
          `UPDATE courses
           SET community_rating = (
             SELECT ROUND(AVG(rating)::numeric, 2) FROM course_reviews
             WHERE course_id = $1 AND deleted_at IS NULL
           ),
           updated_at = NOW()
           WHERE id = $1`,
          [report.course_id],
        );
        await tx(
          `UPDATE course_review_reports
           SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
           WHERE review_id = $4 AND status = 'open'`,
          [nextStatus, admin.id, note, report.review_id],
        );
      } else {
        await tx(
          `UPDATE course_review_reports
           SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
           WHERE id = $4`,
          [nextStatus, admin.id, note, reportId],
        );
      }

      await writeAuditLog(tx, {
        admin,
        action: action === "remove" ? "moderation_review_removed" : "moderation_review_dismissed",
        targetType: "course_review",
        targetId: report.review_id,
        reason: note || report.reason,
        previousValue: { report_id: reportId, status: report.status },
        newValue: { report_id: reportId, status: nextStatus, deleted: action === "remove" },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return true;
    });

    if (!done) return alreadyHandled(c);

    return c.json({ ok: true, action, reportId, reviewId: report.review_id });
  });

  // POST /api/moderation/photos/:photoId/action  { action: 'remove'|'dismiss'|'approve', reportId?, note }
  app.post("/photos/:photoId/action", async (c) => {
    const admin = c.get("admin");
    const photoId = Number(c.req.param("photoId"));
    const body = await c.req.json().catch(() => ({}));
    const action = ["remove", "dismiss", "approve"].includes(body.action) ? body.action : null;
    const note = String(body.note || "").trim() || null;

    if (!Number.isFinite(photoId) || !action) {
      return c.json({ error: "INVALID_REQUEST", message: "Valid photoId and action required." }, 400);
    }

    const photos = await sql(`SELECT * FROM course_photos WHERE id = $1 LIMIT 1`, [photoId]);
    if (!photos.length) return c.json({ error: "NOT_FOUND", message: "Photo not found." }, 404);
    const photo = photos[0];

    const done = await sql.transaction(async (tx) => {
      // The row lock makes a second request wait, then see the reports closed.
      await tx(`SELECT id FROM course_photos WHERE id = $1 FOR UPDATE`, [photoId]);
      const open = await tx(
        `SELECT id FROM course_photo_reports WHERE photo_id = $1 AND status = 'open' LIMIT 1`,
        [photoId],
      );
      const [latest] = await tx(`SELECT moderation_status FROM course_photos WHERE id = $1`, [photoId]);
      // A photo still awaiting approval can be approved without any report.
      if (!open.length && !(action === "approve" && latest?.moderation_status !== "approved")) return false;

      if (action === "remove") {
        await tx(
          `UPDATE course_photos
           SET deleted_at = COALESCE(deleted_at, NOW()),
               moderation_status = 'rejected',
               rejected_at = NOW(),
               rejection_reason = $1,
               moderated_by_admin_id = $2
           WHERE id = $3`,
          [note || "Removed by moderator", admin.id, photoId],
        );
        await tx(
          `UPDATE course_photo_reports
           SET status = 'resolved_removed', reviewed_by_admin_id = $1, reviewed_at = NOW(), resolution_note = $2
           WHERE photo_id = $3 AND status = 'open'`,
          [admin.id, note, photoId],
        );
      } else {
        if (action === "approve") {
          await tx(
            `UPDATE course_photos
             SET moderation_status = 'approved', approved_at = NOW(), moderated_by_admin_id = $1
             WHERE id = $2`,
            [admin.id, photoId],
          );
        }
        const reportId = Number(body.reportId) || null;
        if (reportId) {
          await tx(
            `UPDATE course_photo_reports
             SET status = 'dismissed', reviewed_by_admin_id = $1, reviewed_at = NOW(), resolution_note = $2
             WHERE id = $3 AND photo_id = $4 AND status = 'open'`,
            [admin.id, note, reportId, photoId],
          );
        } else {
          await tx(
            `UPDATE course_photo_reports
             SET status = 'dismissed', reviewed_by_admin_id = $1, reviewed_at = NOW(), resolution_note = $2
             WHERE photo_id = $3 AND status = 'open'`,
            [admin.id, note, photoId],
          );
        }
      }

      await writeAuditLog(tx, {
        admin,
        action:
          action === "remove"
            ? "moderation_photo_removed"
            : action === "approve"
              ? "moderation_photo_approved"
              : "moderation_photo_dismissed",
        targetType: "course_photo",
        targetId: photoId,
        reason: note,
        previousValue: { moderation_status: photo.moderation_status, deleted_at: photo.deleted_at },
        newValue: {
          moderation_status: action === "remove" ? "rejected" : action === "approve" ? "approved" : photo.moderation_status,
          deleted: action === "remove",
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return true;
    });

    if (!done) return alreadyHandled(c);

    return c.json({ ok: true, action, photoId });
  });

  // POST /api/moderation/comments/:reportId/action  { action: 'remove'|'dismiss', note }
  app.post("/comments/:reportId/action", async (c) => {
    const admin = c.get("admin");
    const reportId = Number(c.req.param("reportId"));
    const body = await c.req.json().catch(() => ({}));
    const action = body.action === "remove" ? "remove" : body.action === "dismiss" ? "dismiss" : null;
    const note = String(body.note || "").trim() || null;

    if (!Number.isFinite(reportId) || !action) {
      return c.json({ error: "INVALID_REQUEST", message: "Valid reportId and action required." }, 400);
    }

    const rows = await sql(`SELECT * FROM comment_reports WHERE id = $1 LIMIT 1`, [reportId]);
    if (!rows.length) return c.json({ error: "NOT_FOUND", message: "Comment report not found." }, 404);
    const report = rows[0];

    const allowedTables = new Set(["feed_comments", "community_post_comments", "activity_comments"]);
    if (!allowedTables.has(report.comment_table)) {
      return c.json({ error: "INVALID_COMMENT_TABLE" }, 400);
    }

    const done = await sql.transaction(async (tx) => {
      const [current] = await tx(`SELECT status FROM comment_reports WHERE id = $1 FOR UPDATE`, [reportId]);
      if (current?.status !== "open") return false;

      const nextStatus = action === "remove" ? "resolved_removed" : "dismissed";
      if (action === "remove") {
        await tx(
          `UPDATE ${report.comment_table}
              SET deleted_at = COALESCE(deleted_at, NOW()),
                  removed_by_admin_id = $1,
                  removal_reason = $2
            WHERE id = $3`,
          [admin.id, note || report.reason, report.comment_id],
        );
        await tx(
          `UPDATE comment_reports
              SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
            WHERE comment_table = $4 AND comment_id = $5 AND status = 'open'`,
          [nextStatus, admin.id, note, report.comment_table, report.comment_id],
        );
      } else {
        await tx(
          `UPDATE comment_reports
              SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
            WHERE id = $4`,
          [nextStatus, admin.id, note, reportId],
        );
      }

      await writeAuditLog(tx, {
        admin,
        action: action === "remove" ? "moderation_comment_removed" : "moderation_comment_dismissed",
        targetType: report.comment_table,
        targetId: report.comment_id,
        reason: note || report.reason,
        previousValue: { report_id: reportId, status: report.status },
        newValue: { report_id: reportId, status: nextStatus, deleted: action === "remove" },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return true;
    });

    if (!done) return alreadyHandled(c);

    return c.json({ ok: true, action, reportId, commentId: report.comment_id });
  });

  // POST /api/moderation/profiles/:reportId/action  { action: 'remove'|'suspend'|'dismiss', note }
  app.post("/profiles/:reportId/action", async (c) => {
    const admin = c.get("admin");
    const reportId = Number(c.req.param("reportId"));
    const body = await c.req.json().catch(() => ({}));
    const rawAction = String(body.action || "").toLowerCase();
    const action =
      rawAction === "remove" || rawAction === "suspend"
        ? "suspend"
        : rawAction === "dismiss"
          ? "dismiss"
          : null;
    const note = String(body.note || "").trim() || null;

    if (!Number.isInteger(reportId) || reportId < 1 || !action) {
      return c.json({ error: "INVALID_REQUEST", message: "Valid reportId and action required." }, 400);
    }

    const rows = await sql(`SELECT * FROM user_profile_reports WHERE id = $1 LIMIT 1`, [reportId]);
    if (!rows.length) {
      return c.json({ error: "NOT_FOUND", message: "Profile report not found." }, 404);
    }
    const report = rows[0];

    const done = await sql.transaction(async (tx) => {
      const [current] = await tx(
        `SELECT status FROM user_profile_reports WHERE id = $1 FOR UPDATE`,
        [reportId],
      );
      if (current?.status !== "open") return false;

      const nextStatus = action === "suspend" ? "resolved_suspended" : "dismissed";
      if (action === "suspend") {
        await tx(
          `UPDATE users
              SET is_suspended = true,
                  suspended_at = NOW(),
                  suspended_by_admin_id = $2::uuid,
                  suspension_reason = $3
            WHERE id = $1`,
          [report.reported_user_id, admin.id, note || report.reason],
        );
        // Revoke active app sessions immediately so the suspended user is signed out
        await tx(
          `DELETE FROM auth_sessions
            WHERE "userId" IN (
              SELECT id FROM auth_users
               WHERE LOWER(email) = LOWER((SELECT email FROM users WHERE id = $1))
            )`,
          [report.reported_user_id],
        ).catch(() => {});
        await tx(
          `UPDATE user_profile_reports
              SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
            WHERE reported_user_id = $4 AND status = 'open'`,
          [nextStatus, admin.id, note, report.reported_user_id],
        );
      } else {
        await tx(
          `UPDATE user_profile_reports
              SET status = $1, reviewed_by_admin_id = $2, reviewed_at = NOW(), resolution_note = $3
            WHERE id = $4`,
          [nextStatus, admin.id, note, reportId],
        );
      }

      await writeAuditLog(tx, {
        admin,
        action:
          action === "suspend"
            ? "moderation_user_suspended"
            : "moderation_user_report_dismissed",
        targetType: "user",
        targetId: report.reported_user_id,
        reason: note || report.reason,
        previousValue: { report_id: reportId, status: report.status },
        newValue: {
          report_id: reportId,
          status: nextStatus,
          suspended: action === "suspend",
        },
        ipAddress: getClientIp(c),
        userAgent: getUserAgent(c),
      });
      return true;
    });

    if (!done) return alreadyHandled(c);

    return c.json({ ok: true, action, reportId, reportedUserId: report.reported_user_id });
  });

  return app;
}
