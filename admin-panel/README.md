# Heathland Links — Standalone Private Admin Panel

Private, invite-only administration website for **Heathland Links**, isolated in its own directory (`admin-panel/`) with zero modifications to `mobile/` or `web/`.

## Scope (10 Approved Screens)
- **Authentication & Mandatory 2FA:** Invite-only Sign-In, Single-Use Invite Acceptance, Mandatory TOTP 2FA QR Enrollment (zero skip), and Replay-Protected 2FA Verification on every login.
- **Operations:**
  - **Reports Inbox (`/reports`, default landing):** Centralized inbox for `missing_course`, `missing_club`, and `app_issue` reports with **Mark as Done / Resolved** checkbox and exact client-mandated automated resolution notifications.
  - **Moderation Queue (`/moderation`):** Unified queue for reported feed posts, community posts, course reviews, and course photos with Remove and Dismiss actions.
  - **Club Claims (`/claims`):** Pending/Approved/Rejected tabs, automatic official email-domain match verification, Approve / Reject / Revoke.
- **Catalogue:**
  - **Courses & Clubs (`/courses`):** Search, Visible/Hidden filters, Add/Edit/Hide drawer, club descriptions, logos & course photos, enforcing `Club Name — Course Name — Location`.
  - **Bulk Upload (`/bulk-upload`):** CSV & Excel (`.xlsx`) template download, strict dry-run validation (zero writes on errors), and atomic transaction publishing.
  - **Lists & Rankings (`/lists`):** Create/edit lists, edit descriptions, assign/remove courses, and reorder positions.
- **Governance:**
  - **People (`/people`):** Search members, Block/Unblock, Resend Verification Email, and **Owner-only** Permanent Delete User (typed-email confirmation).
  - **Team & Invites (`/team` — Owner-only):** Generate single-use 48-hour invite links, revoke invites, switch Owner/Editor roles, disable/remove admins (with self-demotion and last-Owner protection), and reset 2FA.
  - **Audit Log (`/audit-log`):** Strictly append-only, immutable ledger enforced by PostgreSQL trigger (`trg_admin_audit_log_immutable`) and HTTP `405` guards, with Before → After field diffs.

Out-of-scope features (analytics, overview dashboard, announcements, club portal, club payments, premium controls) are completely excluded.

## Quick Start

1. **Install dependencies:**
   ```bash
   cd admin-panel
   npm install
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` and set:
   - `DATABASE_URL` — PostgreSQL / Neon connection string
   - `ADMIN_ENCRYPTION_KEY` — 64-character hex key (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `ADMIN_APP_URL` — Public origin of the admin panel (e.g., `https://admin.heathlandlinks.com`)
3. **Run additive database migration:**
   ```bash
   npm run migrate
   # For production databases, also set CONFIRM_PRODUCTION_MIGRATION=1
   ```
4. **Bootstrap the initial Owner account (one-time CLI):**
   ```bash
   npm run bootstrap-owner
   ```
5. **Run in development or production:**
   ```bash
   # Development (run in two terminals)
   npm run dev:server
   npm run dev:client

   # Production build & start
   npm run build
   npm start
   ```
6. **Run security, penetration & functional tests (real PostgreSQL via PGlite):**
   ```bash
   npm test
   ```

## Optional Follow-Up Notes (Existing `web/` & `mobile/` Apps — Left Untouched)
When you are ready to wire the existing apps to the new Admin Panel tables/triggers:
1. **`web/src/app/api/user/account/route.js` (lines 128–134):** Currently updates/deletes rows in `admin_audit_log` during self-deletion. Once `migrations/20261130_admin_panel.sql` applies `trg_admin_audit_log_immutable`, remove those audit-log mutation lines in `web/` so self-deletions don't hit the immutability trigger.
2. **`mobile/src/utils/usePushNotifications.js`:** Add `/profile/edit-memberships` to `safeNotificationPath()` so the `missing_club` resolution CTA deep-links directly to the membership editor.
