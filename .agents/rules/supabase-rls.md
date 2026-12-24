---
trigger: glob
globs: "supabase/**,src/lib/supabase.ts,src/lib/database.types.ts,src/features/auth/**,src/features/admin/**"
description: "Supabase Postgres schema conventions, RLS guardrails, Auth onboarding, and typed RPC usage for 24 Studios Ops."
---

# Supabase & RLS Rules — 24 Studios Ops

## Client & Typing
- Export a single typed client from `src/lib/supabase.ts` using `Database` from `src/lib/database.types.ts`.
- Only read `import.meta.env.VITE_SUPABASE_URL` and `import.meta.env.VITE_SUPABASE_ANON_KEY`. Never reference `service_role` in `src/` or Vite env vars.
- After any SQL migration change, regenerate `src/lib/database.types.ts` via Supabase CLI. Do not cast table rows or `supabase.rpc(...)` responses to `any`.
- Exclude all Supabase API URLs from PWA service-worker runtime caching.

## Auth & Onboarding
- Public sign-ups are disabled; staff are invited in Supabase Auth Dashboard.
- `on_auth_user_created` inserts into `public.profiles` with `role = 'staff'`, `daily_rate = 0`, `is_active = false`.
- Unactivated users (`is_active = false`) must land on `PendingActivationPage` and receive zero operational rows from RLS.
- Never allow `staff` to `UPDATE` `public.profiles` directly (prevents self-escalation of `role`, `daily_rate`, or `is_active`).

## SQL & RLS Invariants (All 18 Tables)
- Enable RLS on **every** `public` table. Never write permissive `USING (true)` policies for `anon` or unverified users.
- Use `SECURITY DEFINER` helpers with `SET search_path = ''`:
  - `public.studio_tz()`, `public.studio_today()`, `public.is_active_user()`, `public.is_admin()`.
  - `REVOKE EXECUTE ... FROM PUBLIC, anon;` and `GRANT EXECUTE ... TO authenticated;` on all privileged helpers and RPCs.
- Store all instants as `timestamptz` (UTC). Derive `work_date`, `scheduled_date`, promo date windows, and dashboard buckets using `public.studio_tz()` (`Asia/Manila`).
- Never hard-delete employees, packages, add-ons, backdrops, promotions, routine templates, or orders. Use `is_active = false`, `is_archived = true`, or `payment_status = 'voided'`.

## Authoritative Writes (RPC-Only Mutations)
- Direct client `INSERT`/`UPDATE` is prohibited on:
  - `orders`, `order_items`, `order_backdrops`, `order_promotions` -> use `create_pos_order`, `record_order_payment`, `void_order`.
  - `time_logs` (for staff) -> use `clock_in`, `clock_out`. (Admin direct edits must populate `admin_note`, `edited_by`, `edited_at`.)
  - `payroll_runs`, `payroll_run_items` -> use `finalize_payroll_run`.
  - `tasks` (for staff) -> use `move_task_status`, `claim_unassigned_task`, `spawn_daily_tasks`.
- Surface Postgres RPC error messages cleanly via `sonner` (`toast.error`) without swallowing validation failures.