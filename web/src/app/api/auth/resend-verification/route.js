/**
 * POST /api/auth/resend-verification
 * Authenticated endpoint for unverified users to resend their 24h verification email.
 */
import sql from "@/app/api/utils/sql";
import { getSessionUserId } from "@/app/api/utils/getUserId";
import { issueVerificationEmail } from "@/app/api/utils/emailVerification";

export async function POST(request) {
  let userId;
  try {
    userId = await getSessionUserId(request);
  } catch {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  try {
    const rows = await sql(
      `SELECT u.id, u.email, u.first_name, au."emailVerified" AS email_verified_at
         FROM users u
         LEFT JOIN auth_users au ON LOWER(TRIM(au.email)) = LOWER(TRIM(u.email))
        WHERE u.id = $1
        LIMIT 1`,
      [userId],
    );
    if (!rows.length || !rows[0].email) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    const user = rows[0];
    if (user.email_verified_at) {
      return Response.json({ ok: true, alreadyVerified: true });
    }

    const result = await issueVerificationEmail({
      email: user.email,
      firstName: user.first_name,
    });

    if (!result.emailSent) {
      return Response.json(
        {
          ok: false,
          alreadyVerified: false,
          emailSent: false,
          error: "Verification email delivery is temporarily unavailable. Please try again shortly.",
        },
        { status: 503 },
      );
    }

    return Response.json({
      ok: true,
      alreadyVerified: false,
      emailSent: true,
      expiresAt: result.expiresAt.toISOString(),
    });
  } catch (error) {
    console.error("[resend-verification] error:", error);
    return Response.json(
      { error: "Unable to send verification email right now." },
      { status: 500 },
    );
  }
}
