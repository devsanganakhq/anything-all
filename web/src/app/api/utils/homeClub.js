/**
 * The home club of golfer `alias` as `viewer` is allowed to see it (SQL).
 *
 * users.home_club_name is a copy of the home membership made for older code, and
 * it carries no visibility setting. Showing it directly leaks a club the golfer
 * marked "private" or "friends". So:
 *   - golfers with no club memberships: the legacy free-text value, as before;
 *   - golfers with memberships: their home membership, only if its visibility
 *     allows this viewer.
 *
 * `alias` is the users table alias in the surrounding query. `viewer` is either
 * a bound parameter such as "$1" or a server-resolved users.id (never request
 * input; anything non-numeric becomes 0, which matches no one).
 */
export function visibleHomeClub(alias, viewer) {
  const v = /^\$\d+$/.test(String(viewer))
    ? viewer
    : String(Math.trunc(Number(viewer)) || 0);
  return `(CASE
    WHEN NOT EXISTS(SELECT 1 FROM user_club_memberships hc WHERE hc.user_id=${alias}.id)
      THEN ${alias}.home_club_name
    ELSE (SELECT hc.club_name FROM user_club_memberships hc
      WHERE hc.user_id=${alias}.id AND hc.membership_type='home'
        AND (hc.visibility='public' OR ${alias}.id=${v}
          OR (hc.visibility='friends' AND EXISTS(SELECT 1 FROM friendships hf
            WHERE hf.status='accepted' AND ((hf.user_id=${v} AND hf.friend_id=${alias}.id)
              OR (hf.friend_id=${v} AND hf.user_id=${alias}.id)))))
      LIMIT 1)
  END)`;
}
