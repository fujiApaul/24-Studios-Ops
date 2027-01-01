-- ============================================================================
-- WARNING: PRE-LAUNCH QA ONLY — WIPES ALL TRANSACTIONAL DATA
-- File: supabase/dev/reset_transactional_data.sql
-- ============================================================================
-- STOP AND READ BEFORE RUNNING:
--   - This script DELETES EVERY ROW (real AND QA!) from all operational and
--     transactional tables so you can reset a staging/pre-launch database
--     before onboarding live studio operations.
--   - DO NOT run this once real customer orders, shifts, attendance, or
--     payroll records exist in production.
--
-- HOW TO RUN:
--   1. Open Supabase Dashboard -> SQL Editor -> New Query.
--   2. Double-check you are on the intended project.
--   3. Paste this entire script and click "Run".
--
-- PRESERVED (UNTOUCHED):
--   - auth.users
--   - public.profiles
--   - public.studio_settings
--   - public.packages
--   - public.addons
--   - public.backdrops
--   - public.promotions
--   - public.task_templates
-- ============================================================================

BEGIN;

-- 1. Kanban tasks (references orders & task_templates)
DELETE FROM public.tasks;

-- 2. Order child tables (references orders, backdrops, promotions)
DELETE FROM public.order_payments;
DELETE FROM public.order_promotions;
DELETE FROM public.order_backdrops;
DELETE FROM public.order_items;

-- 3. Parent orders
DELETE FROM public.orders;

-- 4. Payroll tables (delete runs before adjustments/attendance so 0008's
--    trg_guard_finalized_* triggers do not block wiping finalized periods)
DELETE FROM public.payroll_run_items;
DELETE FROM public.payroll_runs;
DELETE FROM public.payroll_adjustments;

-- 5. Attendance & scheduling tables
DELETE FROM public.attendance_overrides;
DELETE FROM public.time_logs;
DELETE FROM public.shifts;

-- 6. Reset order-number sequence back to 1 (next order -> ORD-YYYYMMDD-0001)
SELECT setval('public.order_no_seq', 1, false);

COMMIT;
