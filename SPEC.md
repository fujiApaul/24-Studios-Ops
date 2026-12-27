# SPEC.md — 24 Studios Ops (Internal Studio Management PWA)

> **Instructions for AI Coding Assistants:** Read this entire file before generating code, SQL, or migrations. Follow every architectural constraint, database contract, and RLS rule below. Do not invent tables, skip Row Level Security, move pricing/discount/payroll math to the client, or install unapproved backend services. Build **one vertical slice at a time** matching the Implementation Phases at the bottom.

---

## 1. Product Overview & Constraints

An internal, mobile-friendly **Progressive Web App (PWA)** for **24 Studios** (**< 5 active staff accounts**). It replaces scattered spreadsheets and chat logs with four connected modules behind authentication:

1. **Dashboard** — Revenue trends, booked sales vs. collected cash (by payment date & method), package/add-on/promo breakdown, backdrop usage stats, task output, shoot turnaround time, and labor cost vs. revenue (Admin-only analytics; simplified "Today" landing screen for Staff).
2. **POS (Internal Order Recorder)** — Tap-friendly catalog organized by 24 Studios' menu (*Solo to Duo*, *Group*, *Birthday*, *Seasonal*), categorized add-ons, multi-backdrop selection (solid + themed), walk-in vs. confirmed booking (₱300 default reservation deposit), split deposit/balance payments, per-head percentage discounts, capped freebies, and variable vouchers.
3. **Staff Attendance, Scheduling & Daily-Rate Payroll** — Server-timestamped clock-in/out, weekly shift schedule, daily-rate attendance credit calculation (full day / half day / override), adjustments, cutoff finalization snapshots, and CSV export.
4. **Hybrid Kanban Board (Daily Tasks + POS Shoot Orders)** — Shared status board combining recurring daily studio routines, ad-hoc ops assignments, and POS-linked shoot cards (with a dedicated shoot-stage tracker and auto 24-hour Google Drive delivery SLA), plus a searchable per-employee **Completed Tasks Log**.

### Explicit Out of Scope (Do NOT Build in V1)
- Public customer-facing booking portal or SEO marketing pages.
- Live card/e-wallet payment processing or fiscal/BIR e-invoicing (POS records payment method tags only).
- Automated statutory/tax payroll deductions (computes **gross estimated pay** plus manual additions/deductions).
- Public self-registration / signup flow.
- Shared front-desk kiosk PIN mode (reserved for optional V1.1).
- Multi-branch / multi-tenant isolation.
- Dark mode (Light Mode editorial theme only in V1).

### Studio Defaults (Configurable in `studio_settings`)
- **Studio Name:** `24 Studios`
- **Timezone:** `Asia/Manila` (UTC+8) — store all timestamps as `timestamptz` (UTC) in Postgres; derive `work_date`, `scheduled_date`, promo date windows, and dashboard date buckets in `studio_settings.timezone`.
- **Currency:** `PHP` (`₱`), formatted with `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })`.
- **Default Reservation Fee:** `300.00` (non-refundable booking downpayment; balance due on session day).
- **Default Digital Delivery SLA:** `24` hours from `session_at` (all soft copies shared via Google Drive).
- **Default Daily-Rate Thresholds:**
  - `half_day_min_hours`: `3.00`
  - `full_day_min_hours`: `6.00`
  - `auto_create_kanban_on_order`: `true`

---

## 2. Tech Stack & Architecture

- **Frontend:** React + Vite + TypeScript (strict mode) — static SPA (no SSR).
- **Styling & UI:** Tailwind CSS v4 (`@tailwindcss/vite`, `@import "tailwindcss";`, `tw-animate-css`) + `shadcn/ui` (Radix primitives, `lucide-react` icons, `sonner` for toasts). Light Mode only per `.agents/rules/design-system.md`.
- **Forms & Validation:** `react-hook-form` + `zod` (client UX validation only; Postgres RPCs re-validate everything).
- **Data Viz & Tables:** `recharts` (dashboard charts) + `@tanstack/react-table` (orders, payroll, completed tasks log).
- **Kanban DnD:** `@dnd-kit/core` + `@dnd-kit/sortable` on desktop, paired with explicit tap-to-move status buttons and shoot-stage steppers on mobile.
- **PWA:** `vite-plugin-pwa` with `registerType: 'prompt'` (show a non-intrusive "Update available — Reload" toast; never force-reload mid-sale).
- **Backend:** Supabase (Postgres + Auth + RLS + SQL RPC functions). No separate Node/Express server required.
- **Hosting:** Cloudflare Pages (static build output: `dist/`, SPA fallback `_redirects` -> `/* /index.html 200`).
- **Environment Variables (frontend-safe ONLY):**
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - **NEVER** reference or commit `service_role` keys inside `src/` or any `VITE_*` variable.

---

## 3. Roles & Authentication (RBAC)

- **Authentication:** Individual email + password via Supabase Auth.
- **Public Sign-Ups:** Disabled in Supabase Auth settings.
- **First-Admin Bootstrap (one-time setup):**
  1. Create your own Admin account in **Supabase Dashboard -> Authentication -> Users**.
  2. Run once in the **Supabase SQL Editor**:
     ```sql
     UPDATE public.profiles SET role = 'admin', is_active = true WHERE email = 'your-admin@email.com';
     ```
- **Ongoing Staff Onboarding (< 5 staff):**
  1. Admin invites/creates user in **Supabase Dashboard -> Authentication -> Users**.
  2. Database trigger `on_auth_user_created` inserts a row in `public.profiles` with `role = 'staff'`, `daily_rate = 0`, and `is_active = false`.
  3. Admin activates the user, confirms their role, and sets their `daily_rate` inside the app's **Staff & Access** screen.
- **Roles:**
  - `admin` — Full access: Dashboard analytics, Catalog & Promotions CRUD, all Orders, voids & manual discounts, Staff management & daily rates, Attendance edits/overrides, Schedules, Payroll preview/finalization/CSV, full Kanban & Routine Templates CRUD.
  - `staff` — Scoped access: Staff "Today" home, POS order creation (using active catalog & configured promotions/vouchers), record remaining balance on open `deposit` orders, view today's/own/open-deposit/active-task orders, toggle backdrop stock status (`available` / `low` / `out`), personal clock-in/out & history, view own schedule & own finalized payslips, view Kanban board & staff directory names, trigger `Load Today's Routines`, claim unassigned tasks, and move status/shoot stage on assigned tasks.

### Core Security Rules (Non-Negotiable)
1. **RLS enabled on ALL tables** in `public` with zero permissive "allow all" policies.
2. **UI hiding is UX, not security.** Every table policy and RPC checks `public.is_active_user()` or `public.is_admin()`.
3. **No privilege escalation:** `staff` cannot `UPDATE` `public.profiles` directly (cannot alter `role`, `daily_rate`, or `is_active`), and cannot read other users' `daily_rate` or `email` (use `get_staff_directory()` for names/avatars).
4. **Authoritative server-side math & clocks:** POS totals, promo/per-head discount math, capped-freebie redemption counts, payment settlement, order numbers, `clock_in`/`clock_out` timestamps, `work_date`, and payroll calculations happen inside Postgres RPCs.
5. **Soft deletes / snapshots only:** Never hard-delete employees, packages, add-ons, backdrops, promotions, routine templates, or orders tied to history. Use `is_active = false`, `is_archived = true`, or `voided` status.

---

## 4. Database Schema (Supabase Postgres)

Migration file: `supabase/migrations/0001_init.sql`

### 4.1 Helper Functions
- `public.studio_tz()` -> `text`: returns `timezone` from `studio_settings WHERE id = 1` (fallback `'Asia/Manila'`).
- `public.studio_today()` -> `date`: `(now() AT TIME ZONE public.studio_tz())::date`.
- `public.is_active_user()` -> `boolean` (`SECURITY DEFINER`, `SET search_path = ''`): true iff `auth.uid()` exists in `public.profiles` with `is_active = true`.
- `public.is_admin()` -> `boolean` (`SECURITY DEFINER`, `SET search_path = ''`): true iff `auth.uid()` exists in `public.profiles` with `role = 'admin' AND is_active = true`.
- `public.can_read_order(p_order_id uuid)` -> `boolean` (`SECURITY DEFINER`, `SET search_path = ''`): true if `is_admin()`, or if `is_active_user()` and the order is from `studio_today()`, has `payment_status = 'deposit'`, was `created_by = auth.uid()`, or is linked to an active non-done task.
- Revoke `EXECUTE` from `public`/`anon` on all helpers and RPCs; grant only to `authenticated`.
- Create sequence `public.order_no_seq` starting at `1`.

### 4.2 Tables (19 Total)

#### `studio_settings`
| Column | Type | Notes |
|---|---|---|
| `id` | `int PK CHECK (id = 1)` | Single-row config table |
| `studio_name` | `text NOT NULL DEFAULT '24 Studios'` | |
| `timezone` | `text NOT NULL DEFAULT 'Asia/Manila'` | IANA TZ identifier |
| `currency_code` | `text NOT NULL DEFAULT 'PHP'` | |
| `default_reservation_fee` | `numeric(10,2) NOT NULL DEFAULT 300.00` | Default deposit preset for bookings |
| `digital_delivery_sla_hours` | `int NOT NULL DEFAULT 24` | Auto-sets shoot task `due_at` |
| `half_day_min_hours` | `numeric(4,2) NOT NULL DEFAULT 3.00` | `>= 0` |
| `full_day_min_hours` | `numeric(4,2) NOT NULL DEFAULT 6.00` | `>= half_day_min_hours` |
| `auto_create_kanban_on_order` | `boolean NOT NULL DEFAULT true` | Default toggle state in POS |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | |

#### `profiles`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK REFERENCES auth.users(id)` | Matches Auth user UUID |
| `full_name` | `text NOT NULL` | |
| `email` | `text NOT NULL UNIQUE` | Copied on user trigger |
| `role` | `text NOT NULL DEFAULT 'staff'` | `CHECK (role IN ('admin','staff'))` |
| `daily_rate` | `numeric(10,2) NOT NULL DEFAULT 0` | `CHECK (daily_rate >= 0)` |
| `is_active` | `boolean NOT NULL DEFAULT false` | Admin must activate |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | |

#### `packages`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `name` | `text NOT NULL` | e.g., `Quick Snap`, `Classic Group`, `Merry in Velvet` |
| `category` | `text NOT NULL` | `CHECK (category IN ('solo_duo','group','birthday','seasonal'))` |
| `price` | `numeric(10,2) NOT NULL CHECK (price >= 0)` | |
| `duration_mins` | `int NOT NULL` | e.g., `10`, `15`, `20`, `25`, `30`, `45`, `60` |
| `min_pax` | `int NOT NULL DEFAULT 1` | |
| `max_pax` | `int NOT NULL DEFAULT 2` | `CHECK (max_pax >= min_pax)` |
| `included_pets` | `int NOT NULL DEFAULT 1` | Studio policy: 1st pet free |
| `included_backdrops_limit` | `int` | `1`, `2`, or `NULL` (= all allowed backdrops) |
| `allowed_backdrop_ids` | `uuid[]` | `NULL` = all active `solid` backdrops; non-null = specific themed/restricted backdrop UUIDs |
| `included_strips` | `int NOT NULL DEFAULT 0` | |
| `included_polaroids` | `int NOT NULL DEFAULT 0` | |
| `included_postcards` | `int NOT NULL DEFAULT 0` | |
| `perks_summary` | `text` | e.g., `Free 1 gift, free 1-2 number balloons` |
| `badge_label` | `text` | Optional UI tag, e.g., `Christmas Promo` |
| `available_from` | `date` | Nullable; seasonal start date (inclusive) |
| `available_until` | `date` | Nullable; seasonal end date (inclusive, `>= available_from`) |
| `allow_promotions` | `boolean NOT NULL DEFAULT true` | `false` exempts package from promos, ID discounts & freebies (Admin Manual Discount still allowed) |
| `is_active` | `boolean NOT NULL DEFAULT true` | Soft delete / manual switch |
| `sort_order` | `int NOT NULL DEFAULT 0` | |

#### `addons`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `name` | `text NOT NULL` | |
| `category` | `text NOT NULL` | `CHECK (category IN ('photo_session','pax','extra_prints','others'))` |
| `price` | `numeric(10,2) NOT NULL CHECK (price >= 0)` | |
| `requires_editing` | `boolean NOT NULL DEFAULT false` | Highlights editing work on Kanban card |
| `available_from` | `date` | Nullable seasonal window |
| `available_until` | `date` | Nullable seasonal window |
| `is_active` | `boolean NOT NULL DEFAULT true` | |
| `sort_order` | `int NOT NULL DEFAULT 0` | |

#### `backdrops`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `name` | `text NOT NULL` | |
| `backdrop_type` | `text NOT NULL DEFAULT 'solid'` | `CHECK (backdrop_type IN ('solid','themed'))` |
| `hex_color` | `text NOT NULL` | `CHECK (hex_color ~ '^#[0-9A-Fa-f]{6}$')` |
| `status` | `text NOT NULL DEFAULT 'available'` | `CHECK (status IN ('available','low','out'))` |
| `available_from` | `date` | Nullable (used for seasonal themed backdrops) |
| `available_until` | `date` | Nullable |
| `is_active` | `boolean NOT NULL DEFAULT true` | |
| `sort_order` | `int NOT NULL DEFAULT 0` | |

#### `promotions` (Discounts, Freebie Vouchers & Capped Early-Bird Perks)
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `name` | `text NOT NULL` | |
| `code` | `text` | Optional short tag/voucher label |
| `promo_type` | `text NOT NULL` | `CHECK (promo_type IN ('percent_per_head','percent_order','fixed_amount','freebie_voucher'))` |
| `discount_value` | `numeric(10,2) NOT NULL DEFAULT 0` | Percent (`0–100`) or PHP amount; `0` for `freebie_voucher` |
| `freebie_label` | `text` | Required when `promo_type = 'freebie_voucher'` |
| `applies_to_categories` | `text[]` | Nullable = all; e.g., `{'solo_duo'}` or `{'group'}` |
| `applies_to_package_ids` | `uuid[]` | Nullable = all packages |
| `requires_id` | `boolean NOT NULL DEFAULT false` | True for valid-ID per-head discounts |
| `requires_paid_booking` | `boolean NOT NULL DEFAULT false` | True for early-bird paid booking freebies |
| `max_redemptions` | `int` | Nullable = unlimited; e.g., `30` (Coin Purse), `15` (Umbrella) |
| `starts_at` | `date` | Nullable |
| `ends_at` | `date` | Nullable (`>= starts_at`) |
| `is_active` | `boolean NOT NULL DEFAULT true` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

#### `orders`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `order_no` | `text NOT NULL UNIQUE` | Format: `ORD-YYYYMMDD-0001` (using `order_no_seq`) |
| `created_by` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `customer_name` | `text NOT NULL` | |
| `booking_type` | `text NOT NULL DEFAULT 'walk_in'` | `CHECK (booking_type IN ('walk_in','booking'))` |
| `session_at` | `timestamptz NOT NULL DEFAULT now()` | Actual shoot date/time (defaults to `now()` for walk-ins) |
| `total_pax` | `int NOT NULL DEFAULT 1 CHECK (total_pax > 0)` | Actual paying headcount (excludes kids < 3) |
| `eligible_heads` | `int NOT NULL DEFAULT 0` | `CHECK (eligible_heads >= 0 AND eligible_heads <= total_pax)` |
| `id_verified` | `boolean NOT NULL DEFAULT false` | Required when a `requires_id` promo is applied |
| `payment_method` | `text NOT NULL` | Initial payment method (`cash` \| `e_wallet` \| `bank` \| `card`) |
| `payment_status` | `text NOT NULL` | `CHECK (payment_status IN ('deposit','paid','voided'))` |
| `subtotal_amount` | `numeric(10,2) NOT NULL` | Computed by RPC |
| `discount_amount` | `numeric(10,2) NOT NULL DEFAULT 0` | Promo + optional Admin manual discount (`<= subtotal`) |
| `total_amount` | `numeric(10,2) NOT NULL` | `subtotal - discount` |
| `amount_paid` | `numeric(10,2) NOT NULL` | Cumulative sum of `order_payments` (`<= total_amount`) |
| `voucher_notes` | `text` | Free-text note for variable/one-off vouchers |
| `notes` | `text` | |
| `void_reason` | `text` | Required when `payment_status = 'voided'` |
| `voided_by` | `uuid REFERENCES profiles(id)` | |
| `voided_at` | `timestamptz` | |
| `work_date` | `date NOT NULL` | Derived in `studio_tz()` at insert |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

#### `order_items`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `order_id` | `uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE` | |
| `item_type` | `text NOT NULL` | `CHECK (item_type IN ('package','addon'))` |
| `item_id` | `uuid NOT NULL` | Reference to package/addon UUID |
| `item_name_snapshot` | `text NOT NULL` | Preserves history after renames |
| `unit_price_snapshot` | `numeric(10,2) NOT NULL` | Preserves history after price edits |
| `quantity` | `int NOT NULL CHECK (quantity > 0)` | |
| `line_total` | `numeric(10,2) NOT NULL` | `unit_price_snapshot * quantity` |

#### `order_backdrops`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `order_id` | `uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE` | |
| `backdrop_id` | `uuid NOT NULL REFERENCES backdrops(id)` | |
| `backdrop_name_snapshot` | `text NOT NULL` | Preserves history if backdrop is renamed |
| **Unique** | `(order_id, backdrop_id)` | |

#### `order_promotions`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `order_id` | `uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE` | |
| `promotion_id` | `uuid NOT NULL REFERENCES promotions(id)` | |
| `promo_name_snapshot` | `text NOT NULL` | |
| `promo_type_snapshot` | `text NOT NULL` | |
| `discount_applied` | `numeric(10,2) NOT NULL DEFAULT 0` | Peso amount subtracted (`0` for freebie vouchers) |
| `freebie_snapshot` | `text` | Snapshot of `freebie_label` |
| **Unique** | `(order_id, promotion_id)` | |

#### `order_payments` (Cash-Flow Ledger for Split Deposit/Balance Methods & Dates)
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `order_id` | `uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE` | |
| `amount` | `numeric(10,2) NOT NULL CHECK (amount > 0)` | |
| `payment_method` | `text NOT NULL` | `CHECK (payment_method IN ('cash','e_wallet','bank','card'))` |
| `payment_kind` | `text NOT NULL` | `CHECK (payment_kind IN ('initial','balance'))` |
| `recorded_by` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `work_date` | `date NOT NULL` | Studio date payment was received (drives cash drawer & dashboard `collected`) |
| `paid_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `notes` | `text` | Optional reference |

#### `shifts`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `user_id` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `shift_date` | `date NOT NULL` | |
| `start_time` | `time NOT NULL` | |
| `end_time` | `time NOT NULL` | Validate `end_time > start_time` |
| `role_label` | `text NOT NULL DEFAULT 'Studio Staff'` | |
| `notes` | `text` | |
| `created_by` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

#### `time_logs`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `user_id` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `work_date` | `date NOT NULL` | Local studio date at `clock_in` |
| `clock_in` | `timestamptz NOT NULL DEFAULT now()` | Server time |
| `clock_out` | `timestamptz` | NULL while shift is active |
| `break_mins` | `int NOT NULL DEFAULT 0 CHECK (break_mins >= 0)` | |
| `source` | `text NOT NULL DEFAULT 'web'` | `CHECK (source IN ('web','mobile'))` |
| `admin_note` | `text` | Append audit text when Admin edits timestamps |
| `edited_by` | `uuid REFERENCES profiles(id)` | |
| `edited_at` | `timestamptz` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

- **Critical Index:** `CREATE UNIQUE INDEX uniq_open_time_log ON public.time_logs (user_id) WHERE clock_out IS NULL;`
- **Check Constraint:** `CHECK (clock_out IS NULL OR clock_out > clock_in)`.

#### `attendance_overrides`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `user_id` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `work_date` | `date NOT NULL` | |
| `status` | `text NOT NULL` | `CHECK (status IN ('present','half_day','absent','paid_leave','unpaid_leave','rest_day','holiday'))` |
| `day_credit` | `numeric(3,2) NOT NULL CHECK (day_credit >= 0)` | |
| `multiplier` | `numeric(4,2) NOT NULL DEFAULT 1.00 CHECK (multiplier >= 0)` | |
| `note` | `text` | |
| `updated_by` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | |
| **Unique** | `(user_id, work_date)` | |

#### `payroll_adjustments`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `user_id` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `effective_date` | `date NOT NULL` | Included in any cutoff where `effective_date BETWEEN p_start AND p_end` |
| `type` | `text NOT NULL` | `CHECK (type IN ('bonus','overtime','commission','holiday_premium','late_deduction','cash_advance','other_deduction'))` |
| `amount` | `numeric(10,2) NOT NULL CHECK (amount > 0)` | Always positive; `type` determines sign |
| `reason` | `text NOT NULL` | |
| `created_by` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

#### `payroll_runs`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `period_start` | `date NOT NULL` | |
| `period_end` | `date NOT NULL` | `CHECK (period_end >= period_start)` |
| `status` | `text NOT NULL DEFAULT 'draft'` | `CHECK (status IN ('draft','finalized'))` |
| `notes` | `text` | |
| `finalized_by` | `uuid REFERENCES profiles(id)` | |
| `finalized_at` | `timestamptz` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| **Unique** | `(period_start, period_end)` | |

#### `payroll_run_items`
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `run_id` | `uuid NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE` | |
| `user_id` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `daily_rate_snapshot` | `numeric(10,2) NOT NULL` | Frozen at finalization |
| `full_days_count` | `int NOT NULL` | |
| `half_days_count` | `int NOT NULL` | |
| `override_days_count` | `int NOT NULL` | |
| `paid_days_total` | `numeric(6,2) NOT NULL` | `SUM(day_credit * multiplier)` |
| `total_worked_hours` | `numeric(6,2) NOT NULL` | Informational |
| `base_pay` | `numeric(10,2) NOT NULL` | `ROUND(paid_days_total * daily_rate_snapshot, 2)` |
| `additions_total` | `numeric(10,2) NOT NULL` | |
| `deductions_total` | `numeric(10,2) NOT NULL` | |
| `net_estimated_pay` | `numeric(10,2) NOT NULL` | `base_pay + additions - deductions` |
| **Unique** | `(run_id, user_id)` | |

#### `task_templates` (Recurring Daily Routines)
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `title` | `text NOT NULL` | |
| `description` | `text` | |
| `task_type` | `text NOT NULL DEFAULT 'daily'` | `CHECK (task_type IN ('daily','ops'))` |
| `default_assignee_id` | `uuid REFERENCES profiles(id)` | Nullable (`Unassigned`) |
| `priority` | `text NOT NULL DEFAULT 'normal'` | `CHECK (priority IN ('low','normal','urgent'))` |
| `days_of_week` | `int[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}'` | ISO weekday (`1=Mon` ... `7=Sun`) |
| `is_active` | `boolean NOT NULL DEFAULT true` | |
| `sort_order` | `int NOT NULL DEFAULT 0` | |
| `created_by` | `uuid REFERENCES profiles(id)` | Nullable for seeded defaults |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

#### `tasks` (Hybrid Daily + Shoot Board)
| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK DEFAULT gen_random_uuid()` | |
| `title` | `text NOT NULL` | |
| `description` | `text` | Includes print breakdown, perks, backdrops, add-ons, & vouchers when linked |
| `task_type` | `text NOT NULL DEFAULT 'daily'` | `CHECK (task_type IN ('daily','ops','shoot'))` |
| `shoot_stage` | `text` | `CHECK (shoot_stage IS NULL OR shoot_stage IN ('queued','shooting','editing','printing_qa','ready_pickup'))` |
| `priority` | `text NOT NULL DEFAULT 'normal'` | `CHECK (priority IN ('low','normal','urgent'))` |
| `scheduled_date` | `date NOT NULL DEFAULT public.studio_today()` | Drives `Today`, `Overdue`, and `Upcoming` views |
| `template_id` | `uuid REFERENCES task_templates(id)` | Nullable |
| `order_id` | `uuid REFERENCES orders(id)` | Nullable |
| `assignee_id` | `uuid REFERENCES profiles(id)` | Nullable (`Unassigned`) |
| `status` | `text NOT NULL DEFAULT 'todo'` | `CHECK (status IN ('todo','in_progress','ready_review','done'))` |
| `position` | `int NOT NULL DEFAULT 1000` | Sort order inside column |
| `due_at` | `timestamptz` | Auto-set to `session_at + 24h` for shoots |
| `completed_at` | `timestamptz` | Auto-managed on `status = 'done'` |
| `is_archived` | `boolean NOT NULL DEFAULT false` | Soft delete |
| `created_by` | `uuid NOT NULL REFERENCES profiles(id)` | |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | |

- **Table Check:** `CHECK (task_type = 'shoot' OR shoot_stage IS NULL)`.
- **No-Duplicate Index:** `CREATE UNIQUE INDEX uniq_template_scheduled_date ON public.tasks (template_id, scheduled_date) WHERE template_id IS NOT NULL AND is_archived = false;`.

### 4.3 Row Level Security (RLS) Matrix

| Table | `SELECT` | `INSERT` / `UPDATE` / `DELETE` |
|---|---|---|
| `studio_settings` | `is_active_user()` | `is_admin()` (no delete) |
| `profiles` | `is_admin()` OR `id = auth.uid()` | `is_admin()` only (blocks self-escalation; use `get_staff_directory()` for coworker names) |
| `packages`, `addons`, `backdrops`, `promotions` | `is_active_user()` | `is_admin()` (staff may change backdrop `status` via RPC) |
| `orders`, `order_items`, `order_backdrops`, `order_promotions`, `order_payments` | `can_read_order(order_id)` | Write via RPCs only (`create_pos_order`, `record_order_payment`, `void_order`) |
| `shifts` | `is_admin()` OR (`is_active_user()` AND `user_id = auth.uid()`) | `is_admin()` only |
| `time_logs` | `is_admin()` OR (`is_active_user()` AND `user_id = auth.uid()`) | Staff via `clock_in` / `clock_out` RPCs only; Admin direct edits permitted with audit columns |
| `attendance_overrides` | `is_admin()` OR (`is_active_user()` AND `user_id = auth.uid()`) | `is_admin()` only |
| `payroll_adjustments` | `is_admin()` OR (`is_active_user()` AND `user_id = auth.uid()`) | `is_admin()` only |
| `payroll_runs` | `is_admin()` OR (`is_active_user()` AND `status = 'finalized'`) | `is_admin()` only (via `finalize_payroll_run`) |
| `payroll_run_items` | `is_admin()` OR (`is_active_user()` AND `user_id = auth.uid()` AND run is `'finalized'`) | `is_admin()` only (via `finalize_payroll_run`) |
| `task_templates` | `is_active_user()` | `is_admin()` only |
| `tasks` | `is_active_user()` AND `is_archived = false` | `is_admin()` full CRUD; Staff update assigned cards via `move_task_status` and claim unassigned cards via `claim_unassigned_task` |

---

## 5. Required Postgres RPCs (14 Total — Business Logic Contract)

1. **`get_staff_directory()`** — Guard: `is_active_user()`. Returns `{ id, full_name, role, is_active }` for active users ordered by `full_name` (never exposes `daily_rate` or `email`).
2. **`get_active_promotions()`** — Guard: `is_active_user()`. Returns active `promotions` within `[starts_at, ends_at]` for `studio_today()` plus server-counted `redemptions_used` and `redemptions_remaining` across all non-voided orders.
3. **`create_pos_order(...)`** — Guard: `is_active_user()` (`manual_discount_amount > 0` requires `is_admin()`). Validates catalog windows, multi-backdrop rules, promo caps (`FOR UPDATE`), at most 1 monetary promo + any freebie vouchers, per-head percentage math, payment status/deposit bounds; inserts `orders`, `order_items`, `order_backdrops`, `order_promotions`, initial `order_payments` (if `amount_paid > 0`), and optional linked `tasks` (`task_type = 'shoot'`, `shoot_stage = 'queued'`, 24h `due_at`).
4. **`record_order_payment(p_order_id uuid, p_additional_amount numeric, p_payment_method text, p_notes text default null)`** — Guard: `is_active_user()`. Rejects voided/paid/overpayment; inserts `order_payments` (`payment_kind = 'balance'`, `work_date = studio_today()`) and updates `orders.amount_paid` / `payment_status`.
5. **`void_order(p_order_id uuid, p_void_reason text)`** — Guard: `is_admin()`. Requires non-empty reason; marks order `voided` (automatically releasing capped freebie slots).
6. **`update_backdrop_status(p_backdrop_id uuid, p_status text)`** — Guard: `is_active_user()`.
7. **`clock_in(p_source text)`** / **`clock_out(p_break_mins int)`** — Guard: `is_active_user()`. Server `now()` and `studio_today()`. Enforces `uniq_open_time_log`.
8. **`get_daily_attendance_summary(p_start date, p_end date, p_user_id uuid default null)`** — Unions `(user_id, work_date)` from `time_logs` and `attendance_overrides`; aggregates split shifts into 1 day credit; applies override or `studio_settings` thresholds; flags `has_open_log`.
9. **`compute_payroll_preview(p_start date, p_end date)`** — Guard: `is_admin()`. Combines `get_daily_attendance_summary`, `profiles.daily_rate`, and `payroll_adjustments` where `effective_date BETWEEN p_start AND p_end`. Returns `open_logs_count` + per-employee rows.
10. **`finalize_payroll_run(p_start date, p_end date, p_notes text default null)`** — Guard: `is_admin()`. Blocks if `open_logs_count > 0`; snapshots `payroll_runs` + `payroll_run_items`.
11. **`get_dashboard_summary(p_start date, p_end date)`** — Guard: `is_admin()`. Excludes voided orders; computes `total_booked_sales` / `outstanding_balance` from `orders` (`work_date` in range) and `total_collected` / `payment_split` from `order_payments` (`work_date` in range); returns KPIs, `daily_trend`, `booking_split`, `top_packages`, `top_addons`, `backdrop_stats`, `promo_stats`, `payment_split`, and `staff_stats`.
12. **`move_task_status(p_task_id uuid, p_status text, p_position int default null, p_shoot_stage text default null)`** — Guard: `is_admin()` OR assigned `staff`. Auto-syncs `shoot_stage` <-> column and `completed_at`.
13. **`spawn_daily_tasks(p_target_date date default null)`** — Guard: `is_active_user()`. Defaults to `studio_today()`; idempotently spawns matching `task_templates`.
14. **`claim_unassigned_task(p_task_id uuid)`** — Guard: `is_active_user()`. Claims unassigned active cards safely.

---

## 6. Module UX & Responsive Layout Rules

Visual aesthetic follows `.agents/rules/design-system.md` (Light Mode editorial paper canvas with `#111111` ink, Aperture Crimson `#8F1D21` / hover `#75171A` primary controls & active indicators, `#DC2626` destructive actions, `Plus Jakarta Sans` + `Playfair Display`, crisp `1px` borders, `tabular-nums`, `>= 44px` touch targets).

| Surface | Primary Device | Navigation Pattern | Priority Screens |
|---|---|---|---|
| **Mobile (Portrait)** | Staff phones | Fixed bottom tab bar (max 4–5 items) | Staff Today (clock-in/out + my daily & shoot tasks), Kanban (tap-to-move buttons), My Attendance/Schedule/Slips |
| **Tablet (Landscape)** | Front desk | Collapsible left rail | POS checkout (2-column grid: catalog left, cart right), Open Deposits, Quick Clock-In |
| **Desktop** | Admin laptop | Persistent left sidebar | Dashboard charts, Weekly Shift Grid, Attendance Overrides, Daily-Rate Payroll + CSV, Kanban Swimlanes & Routines, Catalog/Promos & Staff Admin |

### Module Details
- **POS:** Package tabs (`Solo to Duo`, `Group`, `Birthday`, `Seasonal`), Add-on tabs (`Photo Session`, `Pax`, `Extra Prints`, `Others`), multi-select solid/themed Backdrop swatches with "+ Add Additional Backdrop Color (₱100)" prompt when exceeding package limit, `Walk-in` vs. `Confirmed Booking` (`session_at` + one-tap `₱300 Reservation Fee`), `Total Pax`, active promos from `get_active_promotions()` with live remaining freebie counters and per-head ID check, free-text `Voucher Note`, Admin-only `Manual Discount`, `Create Kanban task` toggle, and offline submit guard.
- **Attendance & Daily-Rate Payroll:** One-tap `Clock In` / `Clock Out` card with elapsed timer and unclosed-prior-shift alert; Admin Attendance Grid (click-to-override popover) and Payroll Cutoff screen (`1st–15th`, `16th–End`, custom, effective-date adjustments, `Finalize Cutoff`, CSV export).
- **Kanban (Hybrid Daily + Shoot Board):** Active columns `To Do` -> `In Progress` -> `Ready / Review`; view toggle (`By Employee` swimlanes / `By Status` columns); filter strips (`Schedule`, `Type`, `Assignee` powered by `get_staff_directory()`); header actions (`Load Today's Routines`, `Manage Routines`, `New Task`); shoot-stage stepper pill + 24h Drive SLA countdown; dedicated `Completed Tasks` tab with Daily Progress Strip.

---

## 7. Folder Structure

```text
24-studios-ops/
├── AGENTS.md
├── SPEC.md
├── .agents/
│   └── rules/
│       ├── design-system.md
│       ├── supabase-rls.md
│       ├── pos.md
│       ├── payroll.md
│       └── kanban.md
├── docs/
│   └── mockups/                 # Screenshots from Claude Design Artifacts / Figma Make
├── index.html
├── vite.config.ts               # React + @tailwindcss/vite + vite-plugin-pwa
├── public/
│   ├── _redirects               # /* /index.html 200 (Cloudflare Pages SPA)
│   └── icons/                   # 192x192, 512x512, maskable PWA icons
├── supabase/
│   ├── migrations/
│   │   └── 0001_init.sql        # 19 tables, indexes, triggers, RLS, 14 RPCs
│   └── seed.sql                 # studio_settings + 24 Studios menu, 14+3 backdrops, promos & routines
└── src/
    ├── main.tsx
    ├── App.tsx                  # Router + AuthProvider + Toaster (sonner)
    ├── index.css                # @import "tailwindcss"; + theme tokens
    ├── lib/
    │   ├── supabase.ts          # Typed createClient<Database>()
    │   ├── database.types.ts    # Generated via supabase gen types typescript
    │   ├── format.ts            # Currency (PHP), studio TZ dates, CSV export helper
    │   └── offline.ts           # Online/offline hook
    ├── components/
    │   ├── ui/                  # shadcn/ui components
    │   ├── layout/              # AppShell (Sidebar desktop / BottomNav mobile), RoleGuard
    │   └── PwaReloadPrompt.tsx
    └── features/
        ├── auth/                # LoginPage, AuthProvider, PendingActivationPage
        ├── today/               # Staff landing view (clock-in + today shift + open tasks)
        ├── dashboard/           # Admin KPIs + Recharts widgets
        ├── pos/                 # PosPage, OpenDepositsTab, OrdersHistoryTab, CatalogAdminPage, PromosAdminPage
        ├── attendance/          # ClockCard, AttendanceHistory, AttendanceOverridesGrid, ShiftsPage
        ├── payroll/             # PayrollPreviewPage, AdjustmentsDialog, FinalizedRunsTab, MyPayslipsPage
        ├── kanban/              # KanbanBoardPage, TaskDialog, TaskTemplatesDialog, CompletedTasksLogPage
        └── admin/               # StaffManagementPage (activate, role, daily_rate), SettingsPage
```

---

## 8. Operational Basics (Backups & PWA)

- **Backups (critical on Supabase Free):** Set up a scheduled GitHub Actions workflow using `pg_dump` (with DB URI in repo secrets) to archive dumps weekly/nightly, and test restoring one dump into a spare project before go-live. Expose CSV exports on Orders, Attendance, Payroll, and Completed Tasks.
- **PWA Updates:** Configure `vite-plugin-pwa` with `registerType: 'prompt'` and exclude Supabase API URLs from service-worker caching so POS prices, promo quotas, orders, and clock-ins always hit live data.

---

## 9. Implementation Phases & Acceptance Checklist

Build sequentially. Do not start the next phase until the current phase passes its verification check.

1. **Phase 1 — Foundation, Auth & RLS**
   - Scaffold Vite + React + TS + Tailwind v4 + `shadcn/ui`; apply `0001_init.sql` + `seed.sql`; bootstrap first Admin; generate `src/lib/database.types.ts`.
   - Build Login, Pending Activation screen, `AppShell`, `StaffManagementPage`, and `SettingsPage`.
   - *Verify:* Unactivated user sees Pending screen and receives zero rows. Active `staff` user cannot update their own `role`/`daily_rate` via browser console and sees coworker names only via `get_staff_directory()`.

2. **Phase 2 — POS Catalog, Multi-Backdrop, Bookings & Promotions**
   - Build `CatalogAdminPage` (packages, add-ons, solid/themed backdrops), `PromosAdminPage` (discounts, freebies, redemption caps), `PosPage`, `OpenDepositsTab`, and `OrdersHistoryTab`.
   - *Verify:* Multi-backdrop orders save to `order_backdrops` and block `out` colors; seasonal packages/promos respect date windows; `get_active_promotions()` shows accurate remaining counts for `staff`; `Quick Snap` (`allow_promotions = false`) blocks all promo codes, ID discounts, and freebie vouchers in UI and `create_pos_order` (Admin manual discount override still allowed); `STU10` (10% Student ID `percent_per_head`) enforces `id_verified` and deducts exact server-side share (e.g., 1 eligible head on a 2-pax package = 5% off package price); capped freebies stop at `max_redemptions` and release a slot when voided; ₱300 booking deposit (GCash) + later balance settlement (Cash) records two distinct `order_payments` rows on their respective dates; `staff` cannot apply `manual_discount_amount`.

3. **Phase 3 — Attendance, Overrides & Schedules**
   - Build `ClockCard`, personal attendance view, `ShiftsPage` (weekly grid), and Admin `AttendanceOverridesGrid`.
   - *Verify:* Duplicate open clock-ins are blocked; split shifts on the same `work_date` sum hours into **1** day credit rather than 2; paid-leave overrides with zero `time_logs` appear in `get_daily_attendance_summary`; thresholds derive `0.50` / `1.00`.

4. **Phase 4 — Hybrid Kanban Board, Daily Routines & Completed Log**
   - Build `TaskTemplatesDialog` + `spawn_daily_tasks()`, wire POS `Create Kanban task` (auto-scheduling on `session_at` with 24h Drive SLA `due_at`, backdrop dots, print/perk summary, editing badge), build `KanbanBoardPage`, and `CompletedTasksLogPage` with the Daily Progress Strip.
   - *Verify:* `Load Today's Routines` is idempotent; shoot stage syncs column automatically; `daily` cards reject `shoot_stage`; Staff B can view order details on an active shoot created yesterday by Staff A; staff can claim unassigned cards but cannot move another employee's assigned card.

5. **Phase 5 — Daily-Rate Payroll & Dashboard**
   - Build `PayrollPreviewPage`, `AdjustmentsDialog` (using `effective_date`), `FinalizedRunsTab`, `MyPayslipsPage`, CSV export, and Admin `DashboardPage` (Recharts including `promo_stats`, `order_backdrops` popularity, and cash-basis `order_payments` collection totals).
   - *Verify:* Finalizing blocks while open logs exist; raising `daily_rate` later leaves finalized `payroll_run_items` untouched; `staff` cannot call `get_dashboard_summary`.

6. **Phase 6 — PWA, Offline Guard & Deploy**
   - Configure `vite-plugin-pwa`, `_redirects`, offline banner, Cloudflare Pages deployment, Sentry error monitoring, and GitHub Actions `pg_dump` backup workflow.
   - *Verify:* Installable on Android/iOS; Supabase API calls bypass SW cache; offline banner disables POS submit cleanly.