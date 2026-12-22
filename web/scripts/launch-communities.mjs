/**
 * Show only the eight launch communities. Nothing is deleted: every other
 * community is marked hidden and can be brought back with --undo.
 *
 *   DATABASE_URL=... node scripts/launch-communities.mjs                      # dry run
 *   DATABASE_URL=... node scripts/launch-communities.mjs --apply --state=FILE
 *   DATABASE_URL=... node scripts/launch-communities.mjs --undo --state=FILE
 *
 * Add --owner=<user id> if the "Top 100 Courses of GB&I" community is missing.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const LAUNCH_COMMUNITIES = [
  ["Golf Travel", "The Best Global Trips", "Trips worth taking, anywhere in the world."],
  ["Top 100 Chasers", "Top 100 Courses of GB&I", "Playing the Top 100 courses of Great Britain and Ireland."],
  ["Regional Golf", "GB&I Links Courses", "Links golf around Great Britain and Ireland."],
  ["Golf Societies", "Heathland Links Golf Society", "The Heathland Links golf society."],
  ["Course Recommendations", "Lost & Forgotten", "Overlooked and forgotten courses worth knowing about."],
  ["Golf Photography", "Golf Thru The Lens", "Golf course photography."],
  ["Golf Architecture", "Golf's Greatest Architecture", "Course design and the architects behind it."],
  ["Club Communities", "Playing Partner Finder", "Find someone to play with."],
].map(([category, name, description]) => ({
  category,
  name,
  description,
  slug: name.toLowerCase().replace(/&/g, "and").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
}));

/** Reads only. Says what --apply would keep, create and hide. */
export async function planLaunchCommunities(query) {
  const existing = await query(
    `SELECT id, name, slug, category, created_by,
            COALESCE((to_jsonb(c)->>'is_hidden')::boolean, false) AS is_hidden
       FROM communities c ORDER BY id`,
  );
  const keep = [];
  const create = [];
  for (const wanted of LAUNCH_COMMUNITIES) {
    const match = existing.find(
      (c) => c.slug === wanted.slug || c.name.trim().toLowerCase() === wanted.name.toLowerCase(),
    );
    if (match) keep.push({ ...wanted, id: match.id, before: match });
    else create.push(wanted);
  }
  const kept = new Set(keep.map((c) => c.id));
  const hide = existing.filter((c) => !kept.has(c.id) && !c.is_hidden);
  const owner = keep.find((c) => c.category === "Top 100 Chasers")?.before.created_by ?? null;
  return { keep, create, hide, owner };
}

export async function applyLaunchCommunities(query, { ownerId = null } = {}) {
  const plan = await planLaunchCommunities(query);
  const owner = ownerId ?? plan.owner;
  if (plan.create.length && !owner) throw new Error("No owner for the new communities. Pass --owner=<user id>.");

  const state = { renamed: plan.keep.map((c) => c.before), created: [], hidden: plan.hide.map((c) => c.id) };
  for (const c of plan.keep) {
    await query(`UPDATE communities SET name=$2, category=$3, is_hidden=false WHERE id=$1`, [c.id, c.name, c.category]);
  }
  for (const c of plan.create) {
    const [row] = await query(
      `INSERT INTO communities (name, slug, description, community_type, created_by, category, member_count)
       VALUES ($1,$2,$3,'public',$4,$5,1) RETURNING id`,
      [c.name, c.slug, c.description, owner, c.category],
    );
    await query(
      `INSERT INTO community_members (community_id, user_id, role) VALUES ($1,$2,'admin')
       ON CONFLICT (community_id, user_id) DO NOTHING`,
      [row.id, owner],
    );
    state.created.push(row.id);
  }
  for (const id of state.hidden) await query(`UPDATE communities SET is_hidden=true WHERE id=$1`, [id]);
  return state;
}

export async function undoLaunchCommunities(query, state) {
  for (const id of state.hidden) await query(`UPDATE communities SET is_hidden=false WHERE id=$1`, [id]);
  for (const id of state.created) await query(`UPDATE communities SET is_hidden=true WHERE id=$1`, [id]);
  for (const c of state.renamed) {
    await query(`UPDATE communities SET name=$2, category=$3, is_hidden=$4 WHERE id=$1`, [
      c.id,
      c.name,
      c.category,
      c.is_hidden,
    ]);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const value = (key) => args.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the database you mean to change.");
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(process.env.DATABASE_URL);
  const query = (text, params = []) => sql(text, params);
  const stateFile = value("state");

  if (args.includes("--undo")) {
    if (!stateFile || !existsSync(stateFile)) throw new Error("--undo needs --state=<file written by --apply>");
    await undoLaunchCommunities(query, JSON.parse(readFileSync(stateFile, "utf8")));
    console.log("Restored.");
    return;
  }

  const plan = await planLaunchCommunities(query);
  console.log("Keep:", plan.keep.map((c) => `#${c.id} ${c.before.name} -> ${c.name}`));
  console.log("Create:", plan.create.map((c) => c.name));
  console.log("Hide:", plan.hide.map((c) => `#${c.id} ${c.name}`));
  if (!args.includes("--apply")) {
    console.log("Dry run: nothing changed.");
    return;
  }
  if (!stateFile) throw new Error("--apply needs --state=<file> so it can be undone");
  if (existsSync(stateFile)) throw new Error("State file already exists; choose a new one.");
  const state = await applyLaunchCommunities(query, { ownerId: Number(value("owner")) || null });
  writeFileSync(stateFile, JSON.stringify(state, null, 2));
  console.log(`Applied. Undo with: --undo --state=${stateFile}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
