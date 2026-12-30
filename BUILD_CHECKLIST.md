# 24 Studios Ops — Build Checklist & Progress Tracker

Use this file to track progress from zero to launch. Work **one phase at a time**, start a **fresh Antigravity conversation** for each new phase, and don’t move forward until every **Green Light Check** passes.

## Progress at a Glance

| Phase       | Focus                                    | Primary Tool(s)        | Status            |
| ----------- | ---------------------------------------- | ---------------------- | ----------------- |
| **Phase 0** | Supabase DB, Local Scaffold & Mockups    | Manual + Claude Free   | `Done`            |
| **Phase 1** | Foundation, Login, Roles & App Shell     | Antigravity (New Chat) | `[ ] Not Started` |
| **Phase 2** | POS, Multi-Backdrop, Bookings & Promos   | Antigravity (New Chat) | `[ ] Not Started` |
| **Phase 3** | Time Clock, Overrides & Shift Schedule   | Antigravity (New Chat) | `[ ] Not Started` |
| **Phase 4** | Hybrid Kanban, Daily Routines & Done Log | Antigravity (New Chat) | `[ ] Not Started` |
| **Phase 5** | Daily-Rate Payroll & Admin Dashboard     | Antigravity (New Chat) | `[ ] Not Started` |
| **Phase 6** | PWA, Offline Guard, Backups & Go-Live    | Antigravity + GitHub   | `[ ] Not Started` |

### Quick Tool Guide (Token-Saving Rules)
- **`[Manual]`** — Do it yourself in the browser or terminal (0 AI tokens).
- **`[Claude Free]`** — Short, 1-task chats for visual mockups (Design Artifacts) or SQL/RLS reviews.
- **`[Antigravity]`** — Multi-file feature builds in **Planning Mode** (always review the plan before approving).
- **`[Copilot]`** — Small copy, padding, color, or 2-line edits via unlimited inline autocomplete.

---

## Phase 0 — Zero-Token Foundation (Before Opening Antigravity)
**Goal:** Lock in your database, TypeScript types, rules, and visual references so Antigravity doesn't waste tokens guessing.

### Supabase Setup
- [x] `[Manual]` Create a Supabase project (choose a nearby region like Singapore).
- [x] `[Manual]` Go to **Authentication -> Providers -> Email** and **turn OFF public sign-ups**.
- [x] `[Claude Free]` *(Optional)* Paste `supabase/migrations/0001_init.sql` into one fresh chat and ask for a quick RLS & security audit.
- [x] `[Manual]` Run `supabase/migrations/0001_init.sql` in the Supabase **SQL Editor**.
- [x] `[Manual]` Run `supabase/seed.sql` in the **SQL Editor** (loads 24 Studios' packages, add-ons, backdrops, promos, and routines).
- [x] `[Manual]` Create **two test accounts** in **Authentication -> Users**:
  - One **Admin** account (your main email).
  - One **Staff** account (for testing permissions in an incognito window).
- [x] `[Manual]` Run the 1-line bootstrap query in SQL Editor to promote your Admin account:
  `UPDATE public.profiles SET role = 'admin', is_active = true WHERE email = 'your-admin@email.com';`

### Local Repo & Rules Setup
- [x] `[Manual]` Create a private GitHub repository (`24-studios-ops`) and scaffold React + Vite + TypeScript + Tailwind v4 + `shadcn/ui`.
- [x] `[Manual]` Drop your foundation files into the repo:
  - `SPEC.md` and `AGENTS.md` (repo root)
  - `.agents/rules/design-system.md`, `supabase-rls.md`, `pos.md`, `payroll.md`, `kanban.md`
  - `src/index.css` + Google Fonts (`Plus Jakarta Sans` & `Playfair Display`) in `index.html`
  - `supabase/migrations/0001_init.sql` and `supabase/seed.sql`
  - `public/_redirects` (`/* /index.html 200`) and your 24 Studios logo/icons in `public/icons/`
- [x] `[Manual]` Create `.env.local` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (verify `.env.local` is in `.gitignore`).
- [x] `[Manual]` Generate strict TypeScript types from Supabase:
  `npx supabase gen types typescript --project-id <your-project-ref> > src/lib/database.types.ts`

### Visual Mockups (Saves Tons of IDE Tokens)
- [x] `[Claude Free]` Generate a **POS Checkout (tablet landscape)** mockup using your monochrome + `#8F1D21` tokens -> save screenshot to `docs/mockups/pos.png`.
- [x] `[Claude Free]` Generate a **Hybrid Kanban (desktop swimlanes + mobile card)** mockup -> save screenshot to `docs/mockups/kanban.png`.
- [x] `[Claude Free]` Generate an **Admin Dashboard** mockup -> save screenshot to `docs/mockups/dashboard.png`.
- [x] `[Manual]` Commit everything (`git commit -m "chore: phase 0 foundation"`).

**Green Light Check**
- [x] `npm run dev` opens cleanly in your browser with the editorial `#F8F8F7` paper background and fonts loaded.
- [x] All 19 tables and seeded packages/backdrops are visible in Supabase Table Editor.
- [x] `src/lib/database.types.ts` exists and has zero errors.

---

## Phase 1 — Foundation, Auth, RBAC & App Shell
**Goal:** Working login, role-based navigation, staff activation, and verified security walls.

### Build Tasks (Open Fresh Antigravity Chat #1)
- [x] `[Antigravity]` Create `src/lib/supabase.ts`, `src/lib/format.ts` (PHP `₱`, `Asia/Manila` dates, CSV helper), and `src/lib/offline.ts`.
- [x] `[Antigravity]` Build `AuthProvider`, `LoginPage` (with full `24 STUDIOS` lockup), `PendingActivationPage`, and `RoleGuard`.
- [x] `[Antigravity]` Build responsive `AppShell` (left sidebar on desktop, collapsible rail on tablet, bottom nav on mobile) and placeholder pages for each route.
- [x] `[Antigravity]` Build Admin `StaffManagementPage` (activate/deactivate staff, set role, set `daily_rate`) and `SettingsPage` (`studio_settings`: reservation fee, SLA hours, daily-rate thresholds).
- [x] `[Copilot]` Tweak spacing, labels, or logo sizing by hand if needed.
- [x] `[Manual]` Run `npm run build` and commit (`feat: phase 1 auth and shell`).

**Green Light Check (Test in Normal + Incognito Windows)**
- [x] Logging in as the **unactivated** test staff account lands on `PendingActivationPage` and cannot access POS, Kanban, or Settings.
- [x] Activating that staff account and setting a daily rate from Admin immediately grants access on refresh.
- [x] As **Staff**, you can only see Staff tabs (no Dashboard, no Payroll Admin, no Staff Management).
- [x] As **Staff**, trying to update your own `role` or `daily_rate` via browser DevTools is rejected by Supabase RLS.

---

## Phase 2 — POS, Multi-Backdrop, Bookings & Promotions
**Goal:** A snappy front-desk checkout that matches 24 Studios' real menu, backdrops, ₱300 deposits, and promos.

### Build Tasks (Open Fresh Antigravity Chat #2 — Attach `@docs/mockups/pos.png`)
- [x] `[Antigravity]` Build Admin `CatalogAdminPage` (manage Packages by category, Add-ons by category, Solid & Themed Backdrops, and seasonal date windows).
- [x] `[Antigravity]` Build Admin `PromosAdminPage` (per-head %, order %, fixed ₱, freebie vouchers, redemption caps, ID/paid-booking flags).
- [x] `[Antigravity]` Build `PosPage` (2-column tablet layout):
  - Package tabs (`Solo to Duo`, `Group`, `Birthday`, `Seasonal` when active)
  - Add-on tabs (`Photo Session`, `Pax`, `Extra Prints`, `Others`) with `>= 44px` `+/-` steppers
  - Multi-select Backdrop swatches (`low` badge, `out` disabled, inline *"+ Add Additional Backdrop Color (₱100)"* prompt when exceeding package limit)
  - Walk-in vs. Confirmed Booking (`session_at` picker + one-tap `₱300 Reservation Fee` preset)
  - Promos panel powered by `get_active_promotions()` (per-head ID check, live freebie remaining count, `voucher_notes`, Admin-only manual discount)
  - Offline banner that disables Submit when disconnected
- [x] `[Antigravity]` Build `OpenDepositsTab` (settle remaining balance via `record_order_payment`) and `OrdersHistoryTab` (Admin `void_order` with required reason).
- [ ] `[Manual]` Run `npm run build` and commit (`feat: phase 2 pos and promos`).

**Green Light Check**
- [x] Selecting 2 backdrops on *Quick Snap* prompts to add `Additional Backdrop Color (₱100)`; *Out of Stock* backdrops cannot be selected.
- [x] *Quick Snap* (`allow_promotions = false`) is exempt from all discounts, promo codes, and freebie vouchers (auto-detached if selected, disabled in Promotions panel, rejected by `create_pos_order`), while Admin Manual Discount remains available.
- [x] Applying the 10% Student ID per-head promo (`STU10`) on an eligible 2-pax package (e.g., *Classic Duo*) with 1 eligible head deducts exactly 5% of the package price (and blocks submission if `Valid ID Verified` is unchecked).
- [x] Booking *Classic Duo* (eligible Solo/Duo) with a ₱300 GCash deposit attaches `FREE Coin Purse` (`29/30 left`), then settling the remaining balance in Cash marks the order `Paid` and records two separate rows in `order_payments`.
- [x] Voiding that order as Admin requires a reason and bumps `FREE Coin Purse` back to `30/30 left`.
- [x] As **Staff**, the `Manual Discount` input is hidden and rejected by the RPC if forced.

---

## Phase 3 — Attendance, Overrides & Weekly Schedules
**Goal:** Reliable server-stamped clock-in/out and daily-rate attendance tracking that prevents double-pay.

### Build Tasks (Open Fresh Antigravity Chat #3)
- [x] `[Antigravity]` Build `ClockCard` (one-tap Clock In / Clock Out via RPCs, live elapsed timer, prominent alert if an unclosed shift exists from a prior date).
- [x] `[Antigravity]` Build personal `AttendanceHistory` (own logs + daily credits) and personal view of `ShiftsPage`.
- [x] `[Antigravity]` Build Admin `ShiftsPage` (weekly schedule grid with shift start/end and role tags).
- [x] `[Antigravity]` Build Admin `AttendanceOverridesGrid` (date x staff matrix calling `get_daily_attendance_summary`, click-to-override popover for `present`, `half_day`, `paid_leave`, `holiday` multipliers, plus audited time-log edits).
- [x] `[Manual]` Run `npm run build` and commit (`feat: phase 3 attendance and schedules`).

**Green Light Check**
- [x] Clocking in twice without clocking out is blocked with a clear error message.
- [x] Logging two separate short punches on the **same `work_date`** combines worked hours into **1** day credit (not 2 days).
- [x] Adding a `paid_leave` override (`day_credit = 1.00`) on a date with zero clock-ins still shows up cleanly in the attendance grid.
- [x] As **Staff**, you can see your own schedule and attendance history, and zero rows from other staff.

---

## Phase 4 — Hybrid Kanban, Daily Routines & Completed Log
**Goal:** One clean board combining daily studio chores and POS shoot orders without cluttering mobile screens.

### Build Tasks (Open Fresh Antigravity Chat #4 — Attach `@docs/mockups/kanban.png`)
- [ ] `[Antigravity]` Build Admin `TaskTemplatesDialog` (manage recurring daily routines & weekdays) and wire `Load Today's Routines` (`spawn_daily_tasks()`).
- [ ] `[Antigravity]` Build `KanbanBoardPage`:
  - Three active columns (`To Do` -> `In Progress` -> `Ready / Review`)
  - Toggle between **By Employee** (swimlanes) and **By Status** (columns), powered by `get_staff_directory()`
  - Filters for Schedule (`Today + Overdue` / `Upcoming` / `All Active`), Type (`All` / `Daily & Ops` / `Shoots`), and Assignee
  - Shoot cards with `ORD-...`, backdrop color dots, print/perk summary, `[EDITING]` badge, 24h Drive SLA countdown, and one-tap `shoot_stage` stepper
  - Desktop `@dnd-kit` drag-and-drop + mobile `>= 44px` tap-to-move buttons (`Claim`, `Start`, `For Review`, `Done`)
- [ ] `[Antigravity]` Build `TaskDialog` (Admin create/edit/assign/archive tasks) and `CompletedTasksLogPage` (paginated Done log + Daily Progress Strip).
- [ ] `[Antigravity]` Build `Staff Today` (`src/features/today/`) combining `ClockCard`, today's shift, and assigned `Today + Overdue` tasks.
- [ ] `[Manual]` Run `npm run build` and commit (`feat: phase 4 hybrid kanban and routines`).

**Green Light Check**
- [ ] Clicking `Load Today's Routines` twice creates today's checklist once with zero duplicates.
- [ ] Creating a POS order with `Create Kanban task` checked spawns a shoot card scheduled on `session_at` with a 24-hour `due_at` and full backdrop/print details.
- [ ] Advancing a shoot card's stage to `Editing` automatically moves it into `In Progress`; completing a card moves it to `Completed Tasks` and updates the Daily Progress Strip.
- [ ] As **Staff**, you can claim an `Unassigned` card and move your own cards, can see coworker names (never rates), and are blocked from moving a card assigned to someone else.

---

## Phase 5 — Daily-Rate Payroll & Admin Dashboard
**Goal:** Accurate cutoff pay calculations with locked snapshots, CSV exports, and real business insights.

### Build Tasks (Open Fresh Antigravity Chat #5 — Attach `@docs/mockups/dashboard.png`)
- [ ] `[Antigravity]` Build Admin `PayrollPreviewPage` (`1st–15th`, `16th–End`, `Last 7 Days`, custom range calling `compute_payroll_preview`), `AdjustmentsDialog` (uses single `effective_date`), `Finalize Cutoff` button, `FinalizedRunsTab`, and CSV export.
- [ ] `[Antigravity]` Build Staff `MyPayslipsPage` (read-only view of own finalized `payroll_run_items`).
- [ ] `[Antigravity]` Build Admin `DashboardPage` calling `get_dashboard_summary` with Recharts widgets:
  - KPI strip (Booked Sales, Cash Collected, Outstanding Balance, Orders, AOV, Discounts, Estimated Labor Cost & %)
  - Daily trend chart (Booked vs. Collected)
  - Top Packages, Top Add-ons, Backdrop Usage swatches, Promo Redemptions, Payment Method split, and Staff Performance table
- [ ] `[Manual]` Run `npm run build` and commit (`feat: phase 5 payroll and dashboard`).

**Green Light Check**
- [ ] `Finalize Cutoff` is disabled (and rejected by DB) if any employee has an unclosed clock-in inside the date range.
- [ ] After finalizing a cutoff, raising an employee's `daily_rate` in Staff Management does **not** change their finalized payslip numbers.
- [ ] Dashboard `Collected` and `Payment Method Split` reflect actual `order_payments` dates (e.g., GCash deposit day vs. Cash balance day) and exclude voided orders.
- [ ] Staff cannot open `/dashboard` or call `get_dashboard_summary` from the console.

---

## Phase 6 — PWA, Offline Guard, Backups & Go-Live
**Goal:** Production deployment on Cloudflare Pages with home-screen install, crash monitoring, and automated DB backups.

### Build & Ops Tasks (Open Fresh Antigravity Chat #6)
- [ ] `[Antigravity]` Configure `vite-plugin-pwa` (`registerType: 'prompt'`, manifest with `24 Studios Ops` name & icons, exclude Supabase API URLs from service-worker caching) + `PwaReloadPrompt.tsx`.
- [ ] `[Antigravity]` Add `.github/workflows/ci.yml` (`npm ci && npx tsc --noEmit && npm run build` on push) and `.github/workflows/backup-db.yml` (nightly/weekly `pg_dump` using repo secret `SUPABASE_DB_URL`).
- [ ] `[Antigravity]` Wire **Sentry Student** error tracking in `src/main.tsx` (using `VITE_SENTRY_DSN`).
- [ ] `[Manual]` Connect your private GitHub repo to **Cloudflare Pages** (build command: `npm run build`, output: `dist`), add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_SENTRY_DSN` in Cloudflare env vars, and deploy.
- [ ] `[Manual]` Add `SUPABASE_DB_URL` to GitHub repo secrets, trigger `backup-db.yml` manually once, and verify the dump file is non-empty.
- [ ] `[Manual]` *(Optional but smart)* Test restoring that dump into a temporary local/spare database so you know backups actually work.

**Green Light Check (Real-Device Dress Rehearsal)**
- [ ] Install the app to the home screen on an **Android/iOS phone** and your **studio tablet**.
- [ ] Toggle Airplane Mode on the tablet -> red offline banner appears and POS Submit button disables cleanly.
- [ ] Reload after reconnecting -> live Supabase prices and open deposits load fresh (never stale cache).
- [ ] Clean out test orders/time logs from your trial run, onboard your real <5 staff accounts, and go live!

---

## End-of-Phase Ritual (Do This After Every Phase)
1. Run `npm run build` and fix any red TypeScript errors.
2. Complete every **Green Light Check** item in Normal + Incognito browser windows.
3. Commit & push to GitHub (`git add . && git commit -m "..." && git push`).
4. Update the **Progress at a Glance** table at the top of this file.
5. Start a **New Conversation** in Antigravity before starting the next phase.