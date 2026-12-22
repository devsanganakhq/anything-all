/**
 * Email through Resend, using the same RESEND_API_KEY and EMAIL_FROM settings
 * as the app server. Returns null when they are not set, and the panel then
 * shows the invite link to copy instead.
 */
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function createMailer({
  apiKey = process.env.RESEND_API_KEY,
  from = process.env.EMAIL_FROM,
  publicAppUrl = process.env.PUBLIC_APP_URL || "https://anything-all.vercel.app",
} = {}) {
  if (!apiKey || !from) return null;

  async function send({ to, subject, html, text }) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!response.ok) throw new Error(`Email provider refused the message (${response.status})`);
  }

  return {
    async sendInvite({ to, role, inviteUrl, invitedBy }) {
      const intro = `${invitedBy || "An administrator"} invited you to the Heathland Links admin panel as ${role}.`;
      await send({
        to,
        subject: "Your Heathland Links admin invitation",
        text: `${intro}\n\nSet your password and two-step sign-in here (the link works once, for 48 hours):\n${inviteUrl}`,
        html: `<p>${escapeHtml(intro)}</p><p><a href="${escapeHtml(inviteUrl)}">Set your password and two-step sign-in</a></p><p>The link works once, for 48 hours.</p>`,
      });
    },
    async sendVerificationEmail({ to, firstName, token }) {
      const base = String(publicAppUrl || "https://anything-all.vercel.app").replace(/\/+$/, "");
      const verifyUrl = `${base}/account/verify-email?token=${encodeURIComponent(token)}`;
      const greeting = firstName ? `Hi ${firstName},` : "Welcome,";
      await send({
        to,
        subject: "Heathland Links — Verify Your Email Address",
        text: `${greeting}\n\nPlease confirm your email address using the link below (valid for 24 hours):\n${verifyUrl}`,
        html: `<p>${escapeHtml(greeting)}</p><p>Please confirm your Heathland Links email address by clicking the link below (valid for 24 hours):</p><p><a href="${escapeHtml(verifyUrl)}">Verify your email address</a></p>`,
      });
    },
  };
}
