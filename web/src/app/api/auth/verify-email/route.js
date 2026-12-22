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
    const rows = await sql(
      `SELECT identifier, token, expires
         FROM auth_verification_token
        WHERE token = $1 OR token = $2
        LIMIT 1`,
      [tokenHash, token],
    );

    if (!rows.length) {
      return Response.json(
        { ok: false, error: "This verification link is invalid or has already been used." },
        { status: 400 },
      );
    }

    const record = rows[0];
    if (new Date(record.expires).getTime() < Date.now()) {
      await sql(
        `DELETE FROM auth_verification_token WHERE LOWER(identifier) = LOWER($1)`,
        [record.identifier],
      );
      return Response.json(
        { ok: false, error: "This verification link has expired. Please request a new one from the app." },
        { status: 400 },
      );
    }

    await sql.transaction([
      sql(
        `UPDATE auth_users
            SET "emailVerified" = COALESCE("emailVerified", NOW())
          WHERE LOWER(TRIM(email)) = LOWER(TRIM($1))`,
        [record.identifier],
      ),
      sql(
        `DELETE FROM auth_verification_token WHERE LOWER(identifier) = LOWER($1)`,
        [record.identifier],
      ),
    ]);

    return Response.json({ ok: true, email: record.identifier });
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
