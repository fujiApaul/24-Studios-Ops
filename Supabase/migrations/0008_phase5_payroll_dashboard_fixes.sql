-- ============================================================================
-- 24 Studios Ops — Phase 5: Payroll Locks, Soft-Void Adjustments & Dashboard
-- Migration: 0008_phase5_payroll_dashboard_fixes.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0007):
--   1. Adds SECURITY DEFINER helpers:
--      - public.is_date_in_finalized_payroll(p_date date)
--      - public.has_payroll_item_in_run(p_run_id uuid)
--   2. Tightens payroll_runs SELECT RLS so staff only see finalized runs that
--      contain their own payroll_run_items row (no recursion).
--   3. Adds soft-delete audit columns (is_active, voided_by, voided_at,
--      void_reason) and 'reimbursement' type to public.payroll_adjustments;
--      revokes direct client INSERT/UPDATE/DELETE and introduces Admin RPCs:
--      - public.create_payroll_adjustment(...)
--      - public.void_payroll_adjustment(...)
--   4. Locks attendance overrides, time log edits, and payroll adjustments
--      against mutations inside finalized payroll periods (in RPCs AND via
--      defense-in-depth BEFORE INSERT/UPDATE/DELETE triggers).
--   5. Enriches compute_payroll_preview() (same 2-arg signature) with
--      open_logs detail list, overlapping_runs, schedule_color, active
--      adjustment counts (incl. 'reimbursement'), and daily_breakdown.
--   6. Hardens finalize_payroll_run() (same 3-arg signature) with advisory
--      lock and explicit overlap check before snapshotting.
--   7. Updates get_dashboard_summary() (same 2-arg signature) to:
--      - Aggregate cash collected, daily collected trend, and payment split
--        from order_payments using (paid_at AT TIME ZONE studio_tz())::date.
--      - Exclude voided orders everywhere and handle linked mid-shoot add-on
--        orders (parent_order_id IS NOT NULL) accurately in order counts, AOV,
--        booking_split, and daily_trend.
--      - Filter payroll_adjustments by is_active = true (incl. reimbursement)
--        for estimated labor cost, include lifetime_redemptions in promo_stats,
--        include schedule_color in staff_stats, and exclude voided orders from
--        shoot turnaround averages.
-- ============================================================================

-- 1. Finalized-Period & RLS Helper Functions
CREATE OR REPLACE FUNCTION public.is_date_in_finalized_payroll(
  p_date date
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.payroll_runs r
    WHERE r.status = 'finalized'
      AND p_date BETWEEN r.period_start AND r.period_end
  );
$$;

CREATE OR REPLACE FUNCTION public.has_payroll_item_in_run(
  p_run_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.payroll_run_items pri
    WHERE pri.run_id = p_run_id
      AND pri.user_id = auth.uid()
  );
$$;

-- 2. Tighten payroll_runs SELECT RLS (staff strictly see their own finalized runs)
DROP POLICY IF EXISTS payroll_runs_select ON public.payroll_runs;
CREATE POLICY payroll_runs_select ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_user()
      AND status = 'finalized'
      AND public.has_payroll_item_in_run(id)
    )
  );

-- 3. Soft-delete, reimbursement type & RPC-only writes on public.payroll_adjustments
ALTER TABLE public.payroll_adjustments
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_reason text;

ALTER TABLE public.payroll_adjustments
  DROP CONSTRAINT IF EXISTS payroll_adjustments_type_check;

ALTER TABLE public.payroll_adjustments
  ADD CONSTRAINT payroll_adjustments_type_check
  CHECK (
    type IN (
      'bonus',
      'overtime',
      'commission',
      'holiday_premium',
      'reimbursement',
      'late_deduction',
      'cash_advance',
      'other_deduction'
    )
  );

CREATE INDEX IF NOT EXISTS idx_payroll_adj_active_date
  ON public.payroll_adjustments (effective_date, user_id)
  WHERE is_active = true;

DROP POLICY IF EXISTS payroll_adjustments_select ON public.payroll_adjustments;
CREATE POLICY payroll_adjustments_select ON public.payroll_adjustments
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_user() AND user_id = auth.uid() AND is_active = true)
  );

DROP POLICY IF EXISTS payroll_adjustments_admin_write ON public.payroll_adjustments;
REVOKE INSERT, UPDATE, DELETE ON public.payroll_adjustments FROM authenticated;

-- 3a. Admin RPC: Create Payroll Adjustment
CREATE OR REPLACE FUNCTION public.create_payroll_adjustment(
  p_user_id uuid,
  p_effective_date date,
  p_type text,
  p_amount numeric,
  p_reason text
)
RETURNS public.payroll_adjustments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.payroll_adjustments;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Employee profile not found';
  END IF;

  IF p_effective_date IS NULL THEN
    RAISE EXCEPTION 'effective_date is required';
  END IF;

  IF public.is_date_in_finalized_payroll(p_effective_date) THEN
    RAISE EXCEPTION 'Cannot add adjustment: % falls within a finalized payroll cutoff', p_effective_date;
  END IF;

  IF p_type NOT IN (
    'bonus',
    'overtime',
    'commission',
    'holiday_premium',
    'reimbursement',
    'late_deduction',
    'cash_advance',
    'other_deduction'
  ) THEN
    RAISE EXCEPTION 'Invalid payroll adjustment type';
  END IF;

  IF p_amount IS NULL OR round(p_amount::numeric, 2) <= 0 THEN
    RAISE EXCEPTION 'Adjustment amount must be greater than zero';
  END IF;

  IF length(trim(COALESCE(p_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Reason/note is required for payroll adjustments';
  END IF;

  INSERT INTO public.payroll_adjustments (
    user_id, effective_date, type, amount, reason, is_active, created_by
  )
  VALUES (
    p_user_id,
    p_effective_date,
    p_type,
    round(p_amount::numeric, 2),
    trim(p_reason),
    true,
    auth.uid()
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 3b. Admin RPC: Soft-Void Payroll Adjustment (zero hard deletes)
CREATE OR REPLACE FUNCTION public.void_payroll_adjustment(
  p_adjustment_id uuid,
  p_void_reason text DEFAULT NULL
)
RETURNS public.payroll_adjustments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.payroll_adjustments;
  v_row public.payroll_adjustments;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  SELECT * INTO v_existing
  FROM public.payroll_adjustments
  WHERE id = p_adjustment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payroll adjustment not found';
  END IF;

  IF NOT v_existing.is_active THEN
    RAISE EXCEPTION 'Payroll adjustment is already voided';
  END IF;

  IF public.is_date_in_finalized_payroll(v_existing.effective_date) THEN
    RAISE EXCEPTION 'Cannot void adjustment: % falls within a finalized payroll cutoff', v_existing.effective_date;
  END IF;

  UPDATE public.payroll_adjustments
  SET is_active = false,
      voided_by = auth.uid(),
      voided_at = now(),
      void_reason = NULLIF(trim(COALESCE(p_void_reason, '')), '')
  WHERE id = v_existing.id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 4. Defense-in-Depth Trigger Guard for Finalized Payroll Periods
CREATE OR REPLACE FUNCTION public.guard_finalized_payroll_period()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_col text := TG_ARGV[0];
  v_old_date date;
  v_new_date date;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old_date := (to_jsonb(OLD) ->> v_col)::date;
    IF v_old_date IS NOT NULL AND public.is_date_in_finalized_payroll(v_old_date) THEN
      RAISE EXCEPTION 'Date % falls within a finalized payroll cutoff and cannot be modified', v_old_date;
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new_date := (to_jsonb(NEW) ->> v_col)::date;
    IF v_new_date IS NOT NULL AND public.is_date_in_finalized_payroll(v_new_date) THEN
      RAISE EXCEPTION 'Date % falls within a finalized payroll cutoff and cannot be modified', v_new_date;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_finalized_time_logs ON public.time_logs;
CREATE TRIGGER trg_guard_finalized_time_logs
  BEFORE INSERT OR UPDATE OR DELETE ON public.time_logs
  FOR EACH ROW EXECUTE FUNCTION public.guard_finalized_payroll_period('work_date');

DROP TRIGGER IF EXISTS trg_guard_finalized_attendance_overrides ON public.attendance_overrides;
CREATE TRIGGER trg_guard_finalized_attendance_overrides
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_overrides
  FOR EACH ROW EXECUTE FUNCTION public.guard_finalized_payroll_period('work_date');

DROP TRIGGER IF EXISTS trg_guard_finalized_payroll_adjustments ON public.payroll_adjustments;
CREATE TRIGGER trg_guard_finalized_payroll_adjustments
  BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.guard_finalized_payroll_period('effective_date');

-- 4a. Finalized-period lock inside upsert_attendance_override (same signature as 0003)
CREATE OR REPLACE FUNCTION public.upsert_attendance_override(
  p_user_id uuid,
  p_work_date date,
  p_status text,
  p_day_credit numeric,
  p_multiplier numeric DEFAULT 1.00,
  p_note text DEFAULT NULL
)
RETURNS public.attendance_overrides
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.attendance_overrides;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Employee profile not found';
  END IF;

  IF p_work_date IS NULL THEN
    RAISE EXCEPTION 'work_date is required';
  END IF;

  IF public.is_date_in_finalized_payroll(p_work_date) THEN
    RAISE EXCEPTION 'Cannot edit override: % falls within a finalized payroll cutoff', p_work_date;
  END IF;

  IF p_status NOT IN ('present', 'half_day', 'absent', 'paid_leave', 'unpaid_leave', 'rest_day', 'holiday') THEN
    RAISE EXCEPTION 'Invalid attendance override status';
  END IF;

  IF p_day_credit IS NULL OR p_day_credit < 0 OR p_day_credit > 9.99 THEN
    RAISE EXCEPTION 'day_credit must be between 0.00 and 9.99';
  END IF;

  IF p_multiplier IS NULL OR p_multiplier < 0 OR p_multiplier > 9.99 THEN
    RAISE EXCEPTION 'multiplier must be between 0.00 and 9.99';
  END IF;

  IF length(trim(COALESCE(p_note, ''))) = 0 THEN
    RAISE EXCEPTION 'Audit note is required when setting an attendance override';
  END IF;

  INSERT INTO public.attendance_overrides (
    user_id, work_date, status, day_credit, multiplier, note, is_active, updated_by, updated_at
  )
  VALUES (
    p_user_id,
    p_work_date,
    p_status,
    round(p_day_credit::numeric, 2),
    round(p_multiplier::numeric, 2),
    trim(p_note),
    true,
    auth.uid(),
    now()
  )
  ON CONFLICT (user_id, work_date) DO UPDATE
  SET status = EXCLUDED.status,
      day_credit = EXCLUDED.day_credit,
      multiplier = EXCLUDED.multiplier,
      note = EXCLUDED.note,
      is_active = true,
      updated_by = auth.uid(),
      updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 4b. Finalized-period lock inside clear_attendance_override (same signature as 0003)
CREATE OR REPLACE FUNCTION public.clear_attendance_override(
  p_user_id uuid,
  p_work_date date,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.attendance_overrides;
  v_editor_name text;
  v_tz text := public.studio_tz();
  v_audit_line text;
  v_merged_note text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF public.is_date_in_finalized_payroll(p_work_date) THEN
    RAISE EXCEPTION 'Cannot clear override: % falls within a finalized payroll cutoff', p_work_date;
  END IF;

  SELECT * INTO v_existing
  FROM public.attendance_overrides
  WHERE user_id = p_user_id
    AND work_date = p_work_date
    AND is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active attendance override found for this date';
  END IF;

  SELECT full_name INTO v_editor_name
  FROM public.profiles
  WHERE id = auth.uid();

  v_audit_line := format(
    '[%s PHT · %s] Cleared override%s',
    to_char(now() AT TIME ZONE v_tz, 'YYYY-MM-DD HH24:MI'),
    COALESCE(NULLIF(trim(v_editor_name), ''), 'Admin'),
    CASE
      WHEN length(trim(COALESCE(p_reason, ''))) > 0 THEN ': ' || trim(p_reason)
      ELSE ''
    END
  );

  v_merged_note := concat_ws(
    E'\n',
    NULLIF(trim(COALESCE(v_existing.note, '')), ''),
    v_audit_line
  );

  UPDATE public.attendance_overrides
  SET is_active = false,
      note = v_merged_note,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = v_existing.id;
END;
$$;

-- 4c. Finalized-period lock inside admin_edit_time_log (same signature as 0003)
CREATE OR REPLACE FUNCTION public.admin_edit_time_log(
  p_time_log_id uuid,
  p_clock_in timestamptz,
  p_clock_out timestamptz,
  p_break_mins int DEFAULT 0,
  p_admin_note text DEFAULT ''
)
RETURNS public.time_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing public.time_logs;
  v_editor_name text;
  v_tz text := public.studio_tz();
  v_new_work_date date;
  v_break int := COALESCE(p_break_mins, 0);
  v_duration_mins numeric;
  v_audit_line text;
  v_merged_note text;
  v_row public.time_logs;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF length(trim(COALESCE(p_admin_note, ''))) = 0 THEN
    RAISE EXCEPTION 'Audit reason is required when editing a time log';
  END IF;

  IF p_clock_in IS NULL THEN
    RAISE EXCEPTION 'clock_in is required';
  END IF;

  IF v_break < 0 THEN
    RAISE EXCEPTION 'break_mins cannot be negative';
  END IF;

  IF p_clock_out IS NOT NULL THEN
    IF p_clock_out <= p_clock_in THEN
      RAISE EXCEPTION 'clock_out must be later than clock_in';
    END IF;

    v_duration_mins := extract(epoch FROM (p_clock_out - p_clock_in)) / 60.0;
    IF v_break >= v_duration_mins THEN
      RAISE EXCEPTION 'Break duration must be less than shift duration';
    END IF;
  END IF;

  SELECT * INTO v_existing
  FROM public.time_logs
  WHERE id = p_time_log_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Time log not found';
  END IF;

  v_new_work_date := (p_clock_in AT TIME ZONE v_tz)::date;

  IF public.is_date_in_finalized_payroll(v_existing.work_date) THEN
    RAISE EXCEPTION 'Cannot edit time log: % falls within a finalized payroll cutoff', v_existing.work_date;
  END IF;

  IF v_new_work_date <> v_existing.work_date
     AND public.is_date_in_finalized_payroll(v_new_work_date) THEN
    RAISE EXCEPTION 'Cannot move time log to %: date falls within a finalized payroll cutoff', v_new_work_date;
  END IF;

  IF p_clock_out IS NULL AND EXISTS (
    SELECT 1
    FROM public.time_logs
    WHERE user_id = v_existing.user_id
      AND id <> p_time_log_id
      AND clock_out IS NULL
  ) THEN
    RAISE EXCEPTION 'This employee already has another open shift. Close it first.';
  END IF;

  SELECT full_name INTO v_editor_name
  FROM public.profiles
  WHERE id = auth.uid();

  v_audit_line := format(
    '[%s PHT · %s] %s',
    to_char(now() AT TIME ZONE v_tz, 'YYYY-MM-DD HH24:MI'),
    COALESCE(NULLIF(trim(v_editor_name), ''), 'Admin'),
    trim(p_admin_note)
  );

  v_merged_note := concat_ws(
    E'\n',
    NULLIF(trim(COALESCE(v_existing.admin_note, '')), ''),
    v_audit_line
  );

  UPDATE public.time_logs
  SET clock_in = p_clock_in,
      clock_out = p_clock_out,
      break_mins = v_break,
      work_date = v_new_work_date,
      admin_note = v_merged_note,
      edited_by = auth.uid(),
      edited_at = now()
  WHERE id = p_time_log_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 5. Enrich compute_payroll_preview (same 2-arg signature as 0001)
CREATE OR REPLACE FUNCTION public.compute_payroll_preview(
  p_start date,
  p_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_open_count int;
  v_open_logs jsonb;
  v_overlapping_runs jsonb;
  v_items jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN
    RAISE EXCEPTION 'p_start must be <= p_end';
  END IF;

  SELECT
    count(*)::int,
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', tl.id,
        'user_id', tl.user_id,
        'full_name', p.full_name,
        'schedule_color', p.schedule_color,
        'work_date', tl.work_date,
        'clock_in', tl.clock_in
      )
      ORDER BY tl.work_date ASC, tl.clock_in ASC
    ), '[]'::jsonb)
  INTO v_open_count, v_open_logs
  FROM public.time_logs tl
  JOIN public.profiles p ON p.id = tl.user_id
  WHERE tl.work_date BETWEEN p_start AND p_end
    AND tl.clock_out IS NULL;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'period_start', r.period_start,
      'period_end', r.period_end,
      'finalized_at', r.finalized_at
    )
    ORDER BY r.period_start ASC
  ), '[]'::jsonb)
  INTO v_overlapping_runs
  FROM public.payroll_runs r
  WHERE r.status = 'finalized'
    AND daterange(r.period_start, r.period_end, '[]') && daterange(p_start, p_end, '[]');

  WITH att AS (
    SELECT * FROM public.get_daily_attendance_summary(p_start, p_end, NULL)
  ),
  att_by_user AS (
    SELECT
      a.user_id,
      count(*) FILTER (WHERE NOT a.is_override AND a.day_credit >= 1.00)::int AS full_days_count,
      count(*) FILTER (WHERE NOT a.is_override AND a.day_credit > 0 AND a.day_credit < 1.00)::int AS half_days_count,
      count(*) FILTER (WHERE a.is_override)::int AS override_days_count,
      COALESCE(SUM(a.day_credit * a.multiplier), 0)::numeric(6,2) AS paid_days_total,
      COALESCE(SUM(a.worked_hours), 0)::numeric(6,2) AS total_worked_hours,
      bool_or(a.has_open_log) AS has_open_log,
      jsonb_agg(
        jsonb_build_object(
          'work_date', a.work_date,
          'worked_hours', a.worked_hours,
          'derived_status', a.derived_status,
          'day_credit', a.day_credit,
          'multiplier', a.multiplier,
          'is_override', a.is_override,
          'override_note', a.override_note,
          'has_open_log', a.has_open_log
        )
        ORDER BY a.work_date ASC
      ) AS daily_breakdown
    FROM att a
    GROUP BY a.user_id
  ),
  adj_by_user AS (
    SELECT
      pa.user_id,
      count(*)::int AS adjustments_count,
      COALESCE(SUM(pa.amount) FILTER (WHERE pa.type IN ('bonus', 'overtime', 'commission', 'holiday_premium', 'reimbursement')), 0)::numeric(10,2) AS additions_total,
      COALESCE(SUM(pa.amount) FILTER (WHERE pa.type IN ('late_deduction', 'cash_advance', 'other_deduction')), 0)::numeric(10,2) AS deductions_total
    FROM public.payroll_adjustments pa
    WHERE pa.effective_date BETWEEN p_start AND p_end
      AND pa.is_active = true
    GROUP BY pa.user_id
  ),
  eligible_users AS (
    SELECT p.id, p.full_name, p.role, p.daily_rate, p.is_active, p.schedule_color
    FROM public.profiles p
    WHERE p.is_active = true
       OR p.id IN (SELECT user_id FROM att_by_user)
       OR p.id IN (SELECT user_id FROM adj_by_user)
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'user_id', u.id,
      'full_name', u.full_name,
      'role', u.role,
      'schedule_color', u.schedule_color,
      'daily_rate', u.daily_rate,
      'full_days_count', COALESCE(au.full_days_count, 0),
      'half_days_count', COALESCE(au.half_days_count, 0),
      'override_days_count', COALESCE(au.override_days_count, 0),
      'paid_days_total', COALESCE(au.paid_days_total, 0),
      'total_worked_hours', COALESCE(au.total_worked_hours, 0),
      'base_pay', round(COALESCE(au.paid_days_total, 0) * u.daily_rate, 2),
      'additions_total', COALESCE(aj.additions_total, 0),
      'deductions_total', COALESCE(aj.deductions_total, 0),
      'adjustments_count', COALESCE(aj.adjustments_count, 0),
      'net_estimated_pay', round(COALESCE(au.paid_days_total, 0) * u.daily_rate, 2) + COALESCE(aj.additions_total, 0) - COALESCE(aj.deductions_total, 0),
      'has_open_log', COALESCE(au.has_open_log, false),
      'daily_breakdown', COALESCE(au.daily_breakdown, '[]'::jsonb)
    )
    ORDER BY u.full_name ASC
  ), '[]'::jsonb)
  INTO v_items
  FROM eligible_users u
  LEFT JOIN att_by_user au ON au.user_id = u.id
  LEFT JOIN adj_by_user aj ON aj.user_id = u.id;

  RETURN jsonb_build_object(
    'period_start', p_start,
    'period_end', p_end,
    'open_logs_count', v_open_count,
    'open_logs', v_open_logs,
    'overlapping_runs', v_overlapping_runs,
    'items', v_items
  );
END;
$$;

-- 6. Harden finalize_payroll_run (same 3-arg signature as 0001)
CREATE OR REPLACE FUNCTION public.finalize_payroll_run(
  p_start date,
  p_end date,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_preview jsonb;
  v_open_count int;
  v_overlap record;
  v_run_id uuid;
  v_item jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN
    RAISE EXCEPTION 'p_start must be <= p_end';
  END IF;

  -- Serialize finalization calls to prevent concurrent overlapping cutoffs
  PERFORM pg_advisory_xact_lock(hashtext('finalize_payroll_run'));

  SELECT period_start, period_end INTO v_overlap
  FROM public.payroll_runs
  WHERE daterange(period_start, period_end, '[]') && daterange(p_start, p_end, '[]')
  ORDER BY period_start ASC
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Cutoff overlaps an existing payroll run (% to %)', v_overlap.period_start, v_overlap.period_end;
  END IF;

  v_preview := public.compute_payroll_preview(p_start, p_end);
  v_open_count := (v_preview->>'open_logs_count')::int;

  IF v_open_count > 0 THEN
    RAISE EXCEPTION 'Cannot finalize payroll while % unclosed time log(s) exist in this period', v_open_count;
  END IF;

  INSERT INTO public.payroll_runs (period_start, period_end, status, notes, finalized_by, finalized_at)
  VALUES (p_start, p_end, 'finalized', NULLIF(trim(COALESCE(p_notes, '')), ''), auth.uid(), now())
  RETURNING id INTO v_run_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_preview->'items') LOOP
    INSERT INTO public.payroll_run_items (
      run_id, user_id, daily_rate_snapshot,
      full_days_count, half_days_count, override_days_count,
      paid_days_total, total_worked_hours,
      base_pay, additions_total, deductions_total, net_estimated_pay
    )
    VALUES (
      v_run_id,
      (v_item->>'user_id')::uuid,
      (v_item->>'daily_rate')::numeric,
      (v_item->>'full_days_count')::int,
      (v_item->>'half_days_count')::int,
      (v_item->>'override_days_count')::int,
      (v_item->>'paid_days_total')::numeric,
      (v_item->>'total_worked_hours')::numeric,
      (v_item->>'base_pay')::numeric,
      (v_item->>'additions_total')::numeric,
      (v_item->>'deductions_total')::numeric,
      (v_item->>'net_estimated_pay')::numeric
    );
  END LOOP;

  RETURN v_run_id;
END;
$$;

-- 7. Update get_dashboard_summary (same 2-arg signature as 0001)
CREATE OR REPLACE FUNCTION public.get_dashboard_summary(
  p_start date,
  p_end date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tz text := public.studio_tz();
  v_booked numeric(10,2);
  v_collected numeric(10,2);
  v_outstanding numeric(10,2);
  v_order_count int;
  v_linked_addon_count int;
  v_aov numeric(10,2);
  v_total_discounts numeric(10,2);
  v_voided_count int;
  v_labor_cost numeric(10,2);
  v_labor_pct numeric(6,2);
  v_daily_trend jsonb;
  v_booking_split jsonb;
  v_top_packages jsonb;
  v_top_addons jsonb;
  v_backdrop_stats jsonb;
  v_promo_stats jsonb;
  v_payment_split jsonb;
  v_staff_stats jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN
    RAISE EXCEPTION 'p_start must be <= p_end';
  END IF;

  -- Booked KPIs (orders created in range, excluding voided; linked add-on orders
  -- contribute revenue/balance/discounts without inflating primary order count / AOV)
  SELECT
    COALESCE(SUM(total_amount) FILTER (WHERE payment_status <> 'voided'), 0),
    COALESCE(SUM(total_amount - amount_paid) FILTER (WHERE payment_status <> 'voided'), 0),
    count(*) FILTER (WHERE payment_status <> 'voided' AND parent_order_id IS NULL)::int,
    count(*) FILTER (WHERE payment_status <> 'voided' AND parent_order_id IS NOT NULL)::int,
    COALESCE(SUM(discount_amount) FILTER (WHERE payment_status <> 'voided'), 0),
    count(*) FILTER (WHERE payment_status = 'voided')::int
  INTO v_booked, v_outstanding, v_order_count, v_linked_addon_count, v_total_discounts, v_voided_count
  FROM public.orders
  WHERE work_date BETWEEN p_start AND p_end;

  v_aov := CASE WHEN v_order_count > 0 THEN round(v_booked / v_order_count, 2) ELSE 0 END;

  -- Collected Cash KPI (strictly from order_payments using paid_at in studio timezone,
  -- excluding payments belonging to voided orders)
  SELECT COALESCE(SUM(op.amount), 0)
  INTO v_collected
  FROM public.order_payments op
  JOIN public.orders o ON o.id = op.order_id
  WHERE (op.paid_at AT TIME ZONE v_tz)::date BETWEEN p_start AND p_end
    AND o.payment_status <> 'voided';

  -- Estimated Labor Cost in range (delegates to get_daily_attendance_summary which
  -- filters attendance_overrides.is_active = true, plus active payroll_adjustments)
  WITH att_cost AS (
    SELECT COALESCE(SUM(round(a.day_credit * a.multiplier * p.daily_rate, 2)), 0) AS base_cost
    FROM public.get_daily_attendance_summary(p_start, p_end, NULL) a
    JOIN public.profiles p ON p.id = a.user_id
  ),
  adj_cost AS (
    SELECT
      COALESCE(SUM(amount) FILTER (WHERE type IN ('bonus', 'overtime', 'commission', 'holiday_premium', 'reimbursement')), 0)
      - COALESCE(SUM(amount) FILTER (WHERE type IN ('late_deduction', 'cash_advance', 'other_deduction')), 0) AS net_adj
    FROM public.payroll_adjustments
    WHERE effective_date BETWEEN p_start AND p_end
      AND is_active = true
  )
  SELECT COALESCE(ac.base_cost, 0) + COALESCE(aj.net_adj, 0)
  INTO v_labor_cost
  FROM att_cost ac, adj_cost aj;

  v_labor_pct := CASE WHEN v_booked > 0 THEN round((v_labor_cost / v_booked) * 100.0, 2) ELSE 0 END;

  -- Daily Trend (gap-filled; collected bucketed by paid_at in studio timezone)
  WITH days AS (
    SELECT gs::date AS d FROM generate_series(p_start, p_end, interval '1 day') gs
  ),
  daily_booked AS (
    SELECT
      work_date AS d,
      COALESCE(SUM(total_amount), 0) AS booked,
      count(*) FILTER (WHERE parent_order_id IS NULL)::int AS orders,
      count(*) FILTER (WHERE parent_order_id IS NOT NULL)::int AS addon_orders
    FROM public.orders
    WHERE work_date BETWEEN p_start AND p_end
      AND payment_status <> 'voided'
    GROUP BY work_date
  ),
  daily_collected AS (
    SELECT
      (op.paid_at AT TIME ZONE v_tz)::date AS d,
      COALESCE(SUM(op.amount), 0) AS collected
    FROM public.order_payments op
    JOIN public.orders o ON o.id = op.order_id
    WHERE (op.paid_at AT TIME ZONE v_tz)::date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY (op.paid_at AT TIME ZONE v_tz)::date
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'date', days.d,
      'booked', COALESCE(db.booked, 0),
      'collected', COALESCE(dc.collected, 0),
      'orders', COALESCE(db.orders, 0),
      'addon_orders', COALESCE(db.addon_orders, 0)
    ) ORDER BY days.d ASC
  ), '[]'::jsonb)
  INTO v_daily_trend
  FROM days
  LEFT JOIN daily_booked db ON db.d = days.d
  LEFT JOIN daily_collected dc ON dc.d = days.d;

  -- Booking Split (linked add-on orders inherit parent booking_type for revenue;
  -- only primary orders increment order count)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('booking_type', effective_booking_type, 'orders', cnt, 'revenue', rev)
    ORDER BY effective_booking_type ASC
  ), '[]'::jsonb)
  INTO v_booking_split
  FROM (
    SELECT
      COALESCE(parent.booking_type, o.booking_type) AS effective_booking_type,
      count(*) FILTER (WHERE o.parent_order_id IS NULL)::int AS cnt,
      COALESCE(SUM(o.total_amount), 0) AS rev
    FROM public.orders o
    LEFT JOIN public.orders parent ON parent.id = o.parent_order_id
    WHERE o.work_date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY COALESCE(parent.booking_type, o.booking_type)
  ) s;

  -- Top Packages (non-voided orders)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('name', item_name, 'category', category, 'qty', qty, 'revenue', rev)
    ORDER BY rev DESC, qty DESC
  ), '[]'::jsonb)
  INTO v_top_packages
  FROM (
    SELECT
      oi.item_name_snapshot AS item_name,
      COALESCE(pk.category, 'other') AS category,
      SUM(oi.quantity)::int AS qty,
      SUM(oi.line_total) AS rev
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    LEFT JOIN public.packages pk ON pk.id = oi.item_id
    WHERE oi.item_type = 'package'
      AND o.work_date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY oi.item_name_snapshot, pk.category
  ) s;

  -- Top Add-ons (includes linked mid-shoot add-on orders; excludes voided)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('name', item_name, 'qty', qty, 'revenue', rev)
    ORDER BY rev DESC, qty DESC
  ), '[]'::jsonb)
  INTO v_top_addons
  FROM (
    SELECT
      oi.item_name_snapshot AS item_name,
      SUM(oi.quantity)::int AS qty,
      SUM(oi.line_total) AS rev
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.item_type = 'addon'
      AND o.work_date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY oi.item_name_snapshot
  ) s;

  -- Backdrop Stats (includes backdrops added via linked add-on orders; excludes voided)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('name', bname, 'backdrop_type', btype, 'hex_color', hex_color, 'status', status, 'count', cnt)
    ORDER BY cnt DESC, bname ASC
  ), '[]'::jsonb)
  INTO v_backdrop_stats
  FROM (
    SELECT
      ob.backdrop_name_snapshot AS bname,
      COALESCE(b.backdrop_type, 'solid') AS btype,
      COALESCE(b.hex_color, '#CCCCCC') AS hex_color,
      COALESCE(b.status, 'available') AS status,
      count(*)::int AS cnt
    FROM public.order_backdrops ob
    JOIN public.orders o ON o.id = ob.order_id
    LEFT JOIN public.backdrops b ON b.id = ob.backdrop_id
    WHERE o.work_date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY ob.backdrop_name_snapshot, b.backdrop_type, b.hex_color, b.status
  ) s;

  -- Promo Stats (excludes voided; includes lifetime non-voided redemptions for capped promos)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'name', pname,
      'promo_type', ptype,
      'redemptions', cnt,
      'lifetime_redemptions', lifetime_cnt,
      'max_redemptions', max_red,
      'total_discount', tot_disc
    )
    ORDER BY cnt DESC, tot_disc DESC
  ), '[]'::jsonb)
  INTO v_promo_stats
  FROM (
    SELECT
      op.promo_name_snapshot AS pname,
      op.promo_type_snapshot AS ptype,
      count(*)::int AS cnt,
      COALESCE(lt.used_count, 0)::int AS lifetime_cnt,
      pr.max_redemptions AS max_red,
      COALESCE(SUM(op.discount_applied), 0) AS tot_disc
    FROM public.order_promotions op
    JOIN public.orders o ON o.id = op.order_id
    LEFT JOIN public.promotions pr ON pr.id = op.promotion_id
    LEFT JOIN (
      SELECT op_all.promotion_id, count(*)::int AS used_count
      FROM public.order_promotions op_all
      JOIN public.orders o_all ON o_all.id = op_all.order_id
      WHERE o_all.payment_status <> 'voided'
      GROUP BY op_all.promotion_id
    ) lt ON lt.promotion_id = op.promotion_id
    WHERE o.work_date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY op.promo_name_snapshot, op.promo_type_snapshot, pr.max_redemptions, lt.used_count
  ) s;

  -- Payment Method Split (strictly from order_payments by paid_at in studio timezone)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('method', payment_method, 'collected', col, 'count', cnt)
    ORDER BY col DESC
  ), '[]'::jsonb)
  INTO v_payment_split
  FROM (
    SELECT op.payment_method, COALESCE(SUM(op.amount), 0) AS col, count(*)::int AS cnt
    FROM public.order_payments op
    JOIN public.orders o ON o.id = op.order_id
    WHERE (op.paid_at AT TIME ZONE v_tz)::date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY op.payment_method
  ) s;

  -- Staff Stats (separate daily/ops vs shoot tasks; turnaround on non-voided order-linked shoots)
  WITH att AS (
    SELECT user_id, COALESCE(SUM(day_credit * multiplier), 0)::numeric(6,2) AS paid_days
    FROM public.get_daily_attendance_summary(p_start, p_end, NULL)
    GROUP BY user_id
  ),
  task_stats AS (
    SELECT
      COALESCE(t.assignee_id, t.completed_by) AS user_id,
      count(*) FILTER (WHERE t.task_type IN ('daily', 'ops'))::int AS done_daily_ops,
      count(*) FILTER (WHERE t.task_type = 'shoot' AND (o.id IS NULL OR o.payment_status <> 'voided'))::int AS done_shoots,
      round(AVG(
        extract(epoch FROM (t.completed_at - o.created_at)) / 60.0
      ) FILTER (
        WHERE t.task_type = 'shoot'
          AND t.order_id IS NOT NULL
          AND o.id IS NOT NULL
          AND o.payment_status <> 'voided'
      )::numeric, 1) AS avg_turnaround_mins
    FROM public.tasks t
    LEFT JOIN public.orders o ON o.id = t.order_id
    WHERE t.is_archived = false
      AND t.status = 'done'
      AND t.completed_at IS NOT NULL
      AND COALESCE(t.assignee_id, t.completed_by) IS NOT NULL
      AND (t.completed_at AT TIME ZONE v_tz)::date BETWEEN p_start AND p_end
    GROUP BY COALESCE(t.assignee_id, t.completed_by)
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'user_id', p.id,
      'full_name', p.full_name,
      'schedule_color', p.schedule_color,
      'paid_days', COALESCE(att.paid_days, 0),
      'completed_daily_ops_tasks', COALESCE(ts.done_daily_ops, 0),
      'completed_shoot_tasks', COALESCE(ts.done_shoots, 0),
      'avg_turnaround_mins', ts.avg_turnaround_mins
    ) ORDER BY p.full_name ASC
  ), '[]'::jsonb)
  INTO v_staff_stats
  FROM public.profiles p
  LEFT JOIN att ON att.user_id = p.id
  LEFT JOIN task_stats ts ON ts.user_id = p.id
  WHERE p.is_active = true OR att.user_id IS NOT NULL OR ts.user_id IS NOT NULL;

  RETURN jsonb_build_object(
    'kpis', jsonb_build_object(
      'total_booked_sales', v_booked,
      'total_collected', v_collected,
      'outstanding_balance', v_outstanding,
      'order_count', v_order_count,
      'linked_addon_order_count', v_linked_addon_count,
      'aov', v_aov,
      'total_discounts', v_total_discounts,
      'estimated_labor_cost', v_labor_cost,
      'labor_pct_of_sales', v_labor_pct,
      'voided_count', v_voided_count
    ),
    'daily_trend', v_daily_trend,
    'booking_split', v_booking_split,
    'top_packages', v_top_packages,
    'top_addons', v_top_addons,
    'backdrop_stats', v_backdrop_stats,
    'promo_stats', v_promo_stats,
    'payment_split', v_payment_split,
    'staff_stats', v_staff_stats
  );
END;
$$;

-- 8. Function Execute Permissions
REVOKE ALL ON FUNCTION public.is_date_in_finalized_payroll(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_payroll_item_in_run(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_payroll_adjustment(uuid, date, text, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_payroll_adjustment(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.guard_finalized_payroll_period() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_attendance_override(uuid, date, text, numeric, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clear_attendance_override(uuid, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_edit_time_log(uuid, timestamptz, timestamptz, int, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.compute_payroll_preview(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_payroll_run(date, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_dashboard_summary(date, date) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_date_in_finalized_payroll(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_payroll_item_in_run(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_payroll_adjustment(uuid, date, text, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_payroll_adjustment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_attendance_override(uuid, date, text, numeric, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_attendance_override(uuid, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_edit_time_log(uuid, timestamptz, timestamptz, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_payroll_preview(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_payroll_run(date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(date, date) TO authenticated;
