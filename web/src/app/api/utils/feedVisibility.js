import sql from "./sql";
import { communityVisible } from "./communityVisible";
import { hasRoundTagsTable, ACCEPTED_TAG_AUDIENCE_SQL } from "./roundTags";
export const feedVisibility = `fp.deleted_at IS NULL
 AND COALESCE(u.is_suspended,false)=false
 AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND ((b.user_id=$1 AND b.friend_id=fp.author_id) OR (b.friend_id=$1 AND b.user_id=fp.author_id)))
 AND (
   (fp.community_id IS NULL AND (
     fp.author_id=$1
     OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND ((f.user_id=$1 AND f.friend_id=fp.author_id) OR (f.friend_id=$1 AND f.user_id=fp.author_id)))
     OR (fp.is_private=false AND COALESCE((u.privacy_settings->>'profile_visible')::boolean,true))
   ))
   OR (fp.community_id IS NOT NULL AND EXISTS(
     SELECT 1 FROM communities c WHERE c.id=fp.community_id AND ${communityVisible("c")}
       AND (
         EXISTS(SELECT 1 FROM community_members m WHERE m.community_id=c.id AND m.user_id=$1)
         OR (c.community_type<>'private' AND fp.is_private=false AND COALESCE((u.privacy_settings->>'profile_visible')::boolean,true))
       )
   ))
 )`;
export async function visibleFeedPost(userId, postId) {
  const hasTags = await hasRoundTagsTable();
  const cond = hasTags
    ? `(${feedVisibility} OR (fp.deleted_at IS NULL AND COALESCE(u.is_suspended,false)=false AND NOT EXISTS(SELECT 1 FROM friendships b WHERE b.status='blocked' AND ((b.user_id=$1 AND b.friend_id=fp.author_id) OR (b.friend_id=$1 AND b.user_id=fp.author_id))) AND ${ACCEPTED_TAG_AUDIENCE_SQL}))`
    : feedVisibility;
  return (
    (
      await sql(
        `SELECT fp.id,fp.author_id FROM feed_posts fp JOIN users u ON u.id=fp.author_id WHERE fp.id=$2 AND ${cond}`,
        [userId, postId],
      )
    )[0] || null
  );
}
