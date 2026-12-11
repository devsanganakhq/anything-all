// Title and description for the link preview of a shared page. Messaging apps
// read these from the server-rendered HTML; they do not run the page.
// Only what anyone may already see is included.
export const SITE_NAME = "Heathland Links";
export const DEFAULT_SHARE_META = {
  title: SITE_NAME,
  description: "Discover golf courses and build your Golf Passport.",
};

const SHARE_PATH = /^\/(course|feed|lists|passport)\/(\d{1,9})\/?$/;

const join = (values) =>
  values.filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ");

export async function shareMeta(sql, pathname) {
  const match = SHARE_PATH.exec(pathname);
  if (!match) return DEFAULT_SHARE_META;
  const [, kind, id] = match;

  if (kind === "course") {
    const [course] = await sql(
      "SELECT name, club_name, county, country FROM courses WHERE id=$1 AND COALESCE(is_hidden,false)=false",
      [Number(id)],
    );
    if (!course) return DEFAULT_SHARE_META;
    const place = join([course.county, course.country]);
    // A public course photo makes the preview; without one the HL logo is used.
    const [photo] = await sql(
      `SELECT image_url FROM course_photos WHERE course_id=$1 AND deleted_at IS NULL
       AND moderation_status='approved' AND image_url ~ '^https://'
       ORDER BY uploaded_at, id LIMIT 1`,
      [Number(id)],
    );
    return {
      title: join([course.club_name, course.name]) || SITE_NAME,
      description: `${place ? `${place}. ` : ""}View this golf course on ${SITE_NAME}.`,
      ...(photo?.image_url ? { image: photo.image_url } : {}),
    };
  }
  if (kind === "lists") {
    const [list] = await sql(
      "SELECT title FROM curated_lists WHERE id=$1 AND is_published",
      [Number(id)],
    );
    if (!list) return DEFAULT_SHARE_META;
    return {
      title: list.title,
      description: `A golf course list on ${SITE_NAME}.`,
    };
  }
  if (kind === "passport") {
    const [golfer] = await sql(
      `SELECT NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), '') AS name
       FROM users WHERE id=$1 AND COALESCE(is_suspended,false)=false
         AND COALESCE((privacy_settings->>'profile_visible')::boolean, true)`,
      [Number(id)],
    );
    return {
      title: golfer?.name ? `${golfer.name}'s Golf Passport` : "Golf Passport",
      description: `See this Golf Passport on ${SITE_NAME}.`,
    };
  }
  // Posts may be friends-only, so their content never appears in a preview.
  return {
    title: `A post on ${SITE_NAME}`,
    description: `Open this post in ${SITE_NAME}.`,
  };
}
