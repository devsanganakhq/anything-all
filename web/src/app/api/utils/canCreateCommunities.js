/**
 * Creating a community is a premium feature. For now only company accounts have
 * it. Sign-up does not verify email addresses yet, so this limits who is offered
 * the feature; it is not proof that someone works for the company.
 */
import sql from "@/app/api/utils/sql";

const COMPANY_DOMAIN = "@heathlandlinks.com";
export const PREMIUM_MESSAGE = "Coming soon with Heathland Links Premium";

// Extra accounts allowed to create, without a new app build: set
// COMMUNITY_CREATOR_EMAILS to a comma-separated list in the server settings.
function extraCreators() {
  return String(process.env.COMMUNITY_CREATOR_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export async function canCreateCommunities(userId) {
  if (!userId) return false;
  const [user] = await sql("SELECT email FROM users WHERE id=$1", [userId]);
  const email = String(user?.email ?? "").trim().toLowerCase();
  return email.endsWith(COMPANY_DOMAIN) || extraCreators().includes(email);
}
