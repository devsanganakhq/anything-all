/**
 * GET  /api/auth/verify-email?token=...  — verify an email verification token
 * POST /api/auth/verify-email            — body: { token }
 */
import sql from "@/app/api/utils/sql";
import { hashVerificationToken } from "@/app/api/utils/emailVerification";

async function consumeToken(rawToken) {
  const token = String(rawToken || "").trim();
  if (!token || token.length < 16) {
    return Response.json(
      { ok: false, error: "Invalid verification link." },
      { status: 400 },
    );
  }

  const tokenHash = hashVerificationToken(token);

  try {
    // Atomically consume a non-expired verification token in a single statement
    const consumed = await sql(
      `WITH consumed AS (
         DELETE FROM auth_verification_token
          WHERE (token = $1 OR token = $2)
            AND expires > NOW()
          RETURNING identifier
       ),
       updated AS (
         UPDATE auth_users au
            SET "emailVerified" = COALESCE(au."emailVerified", NOW())
           FROM consumed c
          WHERE LOWER(TRIM(au.email)) = LOWER(TRIM(c.identifier))
          RETURNING au.email
       )
       SELECT identifier FROM consumed`,
      [tokenHash, token],
    );

    if (!consumed.length) {
      // Distinguish expired tokens so users get a clear message
      const expired = await sql(
        `DELETE FROM auth_verification_token
          WHERE (token = $1 OR token = $2)
            AND expires <= NOW()
          RETURNING identifier`,
        [tokenHash, token],
      );
      if (expired.length) {
        return Response.json(
          { ok: false, error: "This verification link has expired. Please request a new one from the app." },
          { status: 400 },
        );
      }
      return Response.json(
        { ok: false, error: "This verification link is invalid or has already been used." },
        { status: 400 },
      );
    }

    const email = consumed[0].identifier;
    // Remove any other stale tokens for this email
    await sql(
      `DELETE FROM auth_verification_token WHERE LOWER(identifier) = LOWER($1)`,
      [email],
    );

    return Response.json({ ok: true, email });
  } catch (error) {
    console.error("[verify-email] error:", error);
    return Response.json(
      { ok: false, error: "Unable to verify email. Please try again." },
      { status: 500 },
    );
  }
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  return consumeToken(searchParams.get("token"));
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }
  return consumeToken(body?.token);
}
