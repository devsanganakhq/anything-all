/**
 * Creating a community is a premium feature. For now only company accounts have
 * it. Sign-up does not verify email addresses yet, so this limits who is offered
 * the feature; it is not proof that someone works for the company.
 */
import sql from "@/app/api/utils/sql";

const COMPANY_DOMAIN = "@heathlandlinks.com";
export const PREMIUM_MESSAGE = "Premium feature coming soon";

export async function canCreateCommunities(userId) {
  if (!userId) return false;
  const [user] = await sql("SELECT email FROM users WHERE id=$1", [userId]);
  return String(user?.email ?? "")
    .trim()
    .toLowerCase()
    .endsWith(COMPANY_DOMAIN);
}
