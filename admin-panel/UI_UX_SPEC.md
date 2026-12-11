# Heathland Links — Standalone Private Admin Panel UI/UX Design Blueprint

Grounded in the existing brand tokens (`mobile/src/constants/theme.js`) and web admin conventions (`web/src/app/admin/*`), this specification defines the standalone private Admin Panel (`admin-panel`) strictly scoped to the **10 approved screens**. Analytics, overview dashboards, announcements, club portal, club payments, and premium controls are **completely excluded** from navigation, routes, and UI.

## Design Tokens
- **Palette:** Deep Forest `#091811`, Rail `#0F2118`, Primary Green `#1B3828`, Hover `#2C4E3A`, Ivory Canvas `#F5F1EB`, Deep Ivory `#EDE8DF`, Surface `#FFFFFF`, Heritage Gold `#C9952A`, Heather `#6B4F8A`, Text Primary `#1B2E22`, Text Secondary `#5C6755`, Muted `#8A8377`, Border `#E3DED5`, Success `#2C6E49`, Warning `#B45309`, Danger `#B83227`.
- **Typography:** `Cormorant Garamond` (editorial italic serif headings), `Inter` (clean sans UI), `JetBrains Mono` (OTP, IDs, CSV rows, coordinates, diffs, timestamps).
- **Display Naming Rule:** Every course reference renders strictly as **`Club Name — Course Name — Location`**.

## Navigation & Information Architecture
- **Default Landing Route:** `/reports` (Reports Inbox) — no overview/analytics dashboard exists.
- **Sidebar Groups:**
  1. **OPERATIONS:** Reports Inbox (`/reports`), Moderation Queue (`/moderation`), Club Claims (`/claims`)
  2. **CATALOGUE:** Courses & Clubs (`/courses`), Bulk Upload (`/bulk-upload`), Lists & Rankings (`/lists`)
  3. **GOVERNANCE:** People (`/people`), Team & Invites (`/team` — **Owner-only**), Audit Log (`/audit-log` — immutable read-only)
- **Auth Routes:** `/login`, `/invite/:token`, `/2fa/setup` (mandatory, zero skip), `/2fa/verify` (mandatory every login, replay-protected).
