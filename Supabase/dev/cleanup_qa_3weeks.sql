-- ============================================================================
-- 24 Studios Ops — Cleanup 3-Week QA Seed Data ([QA_SEED] rows only)
-- File: supabase/dev/cleanup_qa_3weeks.sql
-- ============================================================================
-- HOW TO RUN:
--   1. Open Supabase Dashboard -> SQL Editor -> New Query.
--   2. Paste this entire script and click "Run".
--
-- SAFETY GUARANTEES:
--   - Wrapped in a single transaction (BEGIN; ... COMMIT;).
--   - Deletes ONLY dummy rows marked with [QA_SEED] (and child rows tied to
--     [QA_SEED] orders) in safe foreign-key order.
--   - Leaves manually created real studio data completely untouched.
--   - Never touches auth.users, public.profiles, public.studio_settings,
--     public.packages, public.addons, public.backdrops, public.promotions,
--     or public.task_templates.
--
-- NOTE (migration 0008+):
--   - If you manually finalized any test payroll_runs overlapping [QA_SEED]
--     dates, delete those test payroll_runs first; otherwise the
--     trg_guard_finalized_* triggers will block deleting [QA_SEED] time_logs
--     or attendance_overrides inside the finalized period.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_payroll_items_deleted int := 0;
  v_payroll_runs_deleted int := 0;
  v_payroll_adjustments_deleted int := 0;
  v_tasks_deleted int := 0;
  v_payments_deleted int := 0;
  v_order_promos_deleted int := 0;
  v_order_backdrops_deleted int := 0;
  v_order_items_deleted int := 0;
  v_child_orders_deleted int := 0;
  v_orders_deleted int := 0;
  v_time_logs_deleted int := 0;
  v_overrides_deleted int := 0;
  v_shifts_deleted int := 0;
BEGIN
  -- 0. Payroll runs FIRST (so 0008's trg_guard_finalized_* triggers do not
  --    block deleting [QA_SEED] adjustments, time_logs, or overrides)
  DELETE FROM public.payroll_run_items
  WHERE run_id IN (
    SELECT id FROM public.payroll_runs WHERE notes LIKE '%[QA_SEED]%'
  );
  GET DIAGNOSTICS v_payroll_items_deleted = ROW_COUNT;

  DELETE FROM public.payroll_runs
  WHERE notes LIKE '%[QA_SEED]%';
  GET DIAGNOSTICS v_payroll_runs_deleted = ROW_COUNT;

  DELETE FROM public.payroll_adjustments
  WHERE reason LIKE '%[QA_SEED]%';
  GET DIAGNOSTICS v_payroll_adjustments_deleted = ROW_COUNT;

  -- 1. Kanban tasks (explicitly tagged OR linked to [QA_SEED] parent/child orders)
  DELETE FROM public.tasks
  WHERE description LIKE '%[QA_SEED]%'
     OR order_id IN (
       SELECT id
       FROM public.orders
       WHERE notes LIKE '%[QA_SEED]%'
          OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
     );
  GET DIAGNOSTICS v_tasks_deleted = ROW_COUNT;

  -- 2. Order child tables (payments, promotions, backdrops, items)
  DELETE FROM public.order_payments
  WHERE order_id IN (
          SELECT id
          FROM public.orders
          WHERE notes LIKE '%[QA_SEED]%'
             OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
        )
     OR notes LIKE '%[QA_SEED]%';
  GET DIAGNOSTICS v_payments_deleted = ROW_COUNT;

  DELETE FROM public.order_promotions
  WHERE order_id IN (
    SELECT id
    FROM public.orders
    WHERE notes LIKE '%[QA_SEED]%'
       OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
  );
  GET DIAGNOSTICS v_order_promos_deleted = ROW_COUNT;

  DELETE FROM public.order_backdrops
  WHERE order_id IN (
    SELECT id
    FROM public.orders
    WHERE notes LIKE '%[QA_SEED]%'
       OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
  );
  GET DIAGNOSTICS v_order_backdrops_deleted = ROW_COUNT;

  DELETE FROM public.order_items
  WHERE order_id IN (
    SELECT id
    FROM public.orders
    WHERE notes LIKE '%[QA_SEED]%'
       OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
  );
  GET DIAGNOSTICS v_order_items_deleted = ROW_COUNT;

  -- 3. Linked child add-on orders BEFORE parent orders (FK safety)
  DELETE FROM public.orders
  WHERE parent_order_id IS NOT NULL
    AND (
      notes LIKE '%[QA_SEED]%'
      OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
    );
  GET DIAGNOSTICS v_child_orders_deleted = ROW_COUNT;

  DELETE FROM public.orders
  WHERE notes LIKE '%[QA_SEED]%';
  GET DIAGNOSTICS v_orders_deleted = ROW_COUNT;

  -- 4. Attendance & scheduling tables
  DELETE FROM public.time_logs
  WHERE admin_note LIKE '%[QA_SEED]%';
  GET DIAGNOSTICS v_time_logs_deleted = ROW_COUNT;

  DELETE FROM public.attendance_overrides
  WHERE note LIKE '%[QA_SEED]%';
  GET DIAGNOSTICS v_overrides_deleted = ROW_COUNT;

  DELETE FROM public.shifts
  WHERE notes LIKE '%[QA_SEED]%';
  GET DIAGNOSTICS v_shifts_deleted = ROW_COUNT;

  RAISE NOTICE
    '[QA_SEED] cleanup complete — payroll_run_items: %, payroll_runs: %, payroll_adjustments: %, tasks: %, order_payments: %, order_promotions: %, order_backdrops: %, order_items: %, child_orders: %, orders: %, time_logs: %, attendance_overrides: %, shifts: %',
    v_payroll_items_deleted,
    v_payroll_runs_deleted,
    v_payroll_adjustments_deleted,
    v_tasks_deleted,
    v_payments_deleted,
    v_order_promos_deleted,
    v_order_backdrops_deleted,
    v_order_items_deleted,
    v_child_orders_deleted,
    v_orders_deleted,
    v_time_logs_deleted,
    v_overrides_deleted,
    v_shifts_deleted;
END
$$;

COMMIT;
