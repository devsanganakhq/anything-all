import { randomBytes, createHash } from "crypto";
import sql from "@/app/api/utils/sql";
import { sendEmail } from "@/app/api/utils/send-email";

export const VERIFICATION_EXPIRY_HOURS = 24;

export function hashVerificationToken(rawToken) {
  return createHash("sha256").update(String(rawToken)).digest("hex");
}

export function buildVerificationUrl(rawToken) {
  const origin =
    process.env.AUTH_URL ||
    process.env.NEXT_PUBLIC_CREATE_APP_URL ||
    "https://anything-all.vercel.app";
  const url = new URL("/account/verify-email", origin);
  url.searchParams.set("token", rawToken);
  return url.toString();
}

/**
 * Generates a fresh 24-hour verification token, stores its SHA-256 hash in
 * `auth_verification_token` (matching admin-panel/server/routes/people.js),
 * and sends a branded Resend email.
 */
export async function issueVerificationEmail({ email, firstName = null }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) throw new Error("Email required");

  const rawToken = randomBytes(24).toString("hex");
  const tokenHash = hashVerificationToken(rawToken);
  const expiresAt = new Date(
    Date.now() + VERIFICATION_EXPIRY_HOURS * 60 * 60 * 1000,
  );

  await sql(
    `DELETE FROM auth_verification_token WHERE LOWER(identifier) = LOWER($1)`,
    [cleanEmail],
  );
  await sql(
    `INSERT INTO auth_verification_token (identifier, token, expires)
     VALUES ($1, $2, $3)`,
    [cleanEmail, tokenHash, expiresAt.toISOString()],
  );

  const verifyUrl = buildVerificationUrl(rawToken);
  const safeName = firstName
    ? String(firstName)
        .trim()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
    : "";
  const greeting = safeName ? `Hi ${safeName},` : "Welcome,";
  const plainGreeting = firstName ? `Hi ${String(firstName).trim()},` : "Welcome,";

  let emailSent = false;
  if (process.env.RESEND_API_KEY) {
    await sendEmail({
      to: cleanEmail,
      subject: "Heathland Links — Verify Your Email Address",
      html: `
        <!DOCTYPE html>
        <html lang="en">
        <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
        <body style="margin:0;padding:0;background:#1B3828;font-family:system-ui,-apple-system,sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#1B3828;padding:40px 16px;">
            <tr><td align="center">
              <table width="100%" style="max-width:480px;background:#F5F1EB;border-radius:8px;overflow:hidden;">
                <tr>
                  <td style="background:#1B3828;padding:32px 40px;text-align:center;">
                    <p style="margin:0;font-size:10px;font-weight:700;letter-spacing:3px;color:#F5F1EB;text-transform:uppercase;">HEATHLAND LINKS</p>
                    <p style="margin:8px 0 0;font-size:22px;font-weight:300;font-style:italic;color:#F5F1EB;">Verify Your Email</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:36px 40px;">
                    <p style="margin:0 0 14px;font-size:14px;color:#3a4f40;line-height:1.7;">${greeting}</p>
                    <p style="margin:0 0 16px;font-size:14px;color:#3a4f40;line-height:1.7;">
                      Thank you for joining Heathland Links. Please confirm your email address using the button below.
                    </p>
                    <p style="margin:0 0 28px;font-size:13px;color:#7a8570;line-height:1.7;">
                      This verification link is valid for <strong>24 hours</strong>.
                    </p>
                    <table cellpadding="0" cellspacing="0" width="100%">
                      <tr><td align="center">
                        <a href="${verifyUrl}"
                           style="display:inline-block;background:#1B3828;color:#F5F1EB;text-decoration:none;
                                  font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;
                                  padding:16px 36px;border-radius:50px;">
                          VERIFY EMAIL
                        </a>
                      </td></tr>
                    </table>
                    <p style="margin:28px 0 0;font-size:12px;color:#7a8570;word-break:break-all;">
                      If the button doesn't work, copy and paste this link into your browser:<br/>
                      <a href="${verifyUrl}" style="color:#1B3828;">${verifyUrl}</a>
                    </p>
                  </td>
                </tr>
                <tr>
                  <td style="background:#EDE8DF;padding:20px 40px;text-align:center;">
                    <p style="margin:0;font-size:11px;color:#a89f93;">
                      &copy; ${new Date().getFullYear()} Heathland Links. All rights reserved.
                    </p>
                  </td>
                </tr>
              </table>
            </td></tr>
          </table>
        </body>
        </html>
      `,
      text: `Heathland Links — Verify Your Email Address\n\n${plainGreeting}\n\nPlease confirm your email address by visiting the link below (valid for 24 hours):\n\n${verifyUrl}`,
    });
    emailSent = true;
  }

  return { rawToken, tokenHash, expiresAt, verifyUrl, emailSent };
}
