// Read side of the owner-managed images. The admin panel writes them.
export const DEFAULT_IMAGE_KEY = "default_listing_image";
// The Heathland Links image used until the owner uploads another (web/public).
export const BUILT_IN_IMAGE = "/default-listing-image.jpg";

// Postgres "undefined_table": the migration has not been applied yet.
const missingTable = (error) => error?.code === "42P01";

export const imageUrl = (id) => `/api/branding/image?v=${id}`;

export function brandingService(sql) {
  const service = {
    /** null url = use the image built into the app. */
    async current() {
      try {
        const rows = await sql(
          "SELECT image_id FROM branding_settings WHERE key=$1",
          [DEFAULT_IMAGE_KEY],
        );
        const id = rows[0]?.image_id ?? null;
        return { id, url: id ? imageUrl(id) : null };
      } catch (error) {
        if (missingTable(error)) return { id: null, url: null };
        throw error;
      }
    },
    /**
     * Adds image_url (the list's own image, else the default) and has_image
     * (true only for its own) to list rows.
     */
    async withListImages(lists) {
      if (!lists.length) return lists;
      const fallback = (await service.current()).url || BUILT_IN_IMAGE;
      return lists.map((list) => ({
        ...list,
        has_image: Boolean(list.image_id),
        image_url: list.image_id ? imageUrl(list.image_id) : fallback,
      }));
    },
    async image(id) {
      if (!/^[1-9]\d{0,8}$/.test(String(id || ""))) return null;
      try {
        const rows = await sql(
          "SELECT content_type, encode(data,'base64') AS data FROM branding_images WHERE id=$1",
          [Number(id)],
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
  return service;
}
