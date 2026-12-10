// Read side of the owner-managed default course image. The admin panel writes it.
export const DEFAULT_COURSE_KEY = "default_course";

// Postgres "undefined_table": the migration has not been applied yet.
const missingTable = (error) => error?.code === "42P01";

export function brandingService(sql) {
  return {
    /** null url = use the image built into the app. */
    async current() {
      try {
        const rows = await sql(
          "SELECT image_id FROM branding_settings WHERE key=$1",
          [DEFAULT_COURSE_KEY],
        );
        const id = rows[0]?.image_id ?? null;
        return { id, url: id ? `/api/branding/default-course-image?v=${id}` : null };
      } catch (error) {
        if (missingTable(error)) return { id: null, url: null };
        throw error;
      }
    },
    async image(id) {
      if (!/^[1-9]\d{0,8}$/.test(String(id || ""))) return null;
      try {
        const rows = await sql(
          "SELECT content_type, encode(data,'base64') AS data FROM branding_images WHERE id=$1 AND kind=$2",
          [Number(id), DEFAULT_COURSE_KEY],
        );
        if (!rows[0]) return null;
        return {
          contentType: rows[0].content_type,
          body: Buffer.from(rows[0].data, "base64"),
        };
      } catch (error) {
        if (missingTable(error)) return null;
        throw error;
      }
    },
  };
}
