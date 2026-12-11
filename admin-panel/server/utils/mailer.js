/**
 * Email through Resend, using the same RESEND_API_KEY and EMAIL_FROM settings
 * as the app server. Returns null when they are not set, and the panel then
 * shows the invite link to copy instead.
 */
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function createMailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM } = {}) {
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
  };
}
