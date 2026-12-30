-- ============================================================================
-- 24 Studios Ops — Phase 3: Attendance Soft-Delete, Overrides & Audited Edits
-- Migration: 0003_phase3_attendance_fixes.sql
-- ============================================================================
-- Additive migration for Phase 3 (does NOT modify 0001 or 0002):
--   1. Adds is_active soft-delete + updated_at audit columns to public.shifts.
--   2. Adds is_active soft-disable support to public.attendance_overrides and
--      filters inactive overrides out of get_daily_attendance_summary().
--   3. Adds Admin SECURITY DEFINER RPCs:
--      - public.upsert_attendance_override(...)
--      - public.clear_attendance_override(...)
--      - public.admin_edit_time_log(...)
-- ============================================================================

-- 1. Soft-delete & updated_at columns on public.shifts
ALTER TABLE public.shifts
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS trg_shifts_updated_at ON public.shifts;
CREATE TRIGGER trg_shifts_updated_at
  BEFORE UPDATE ON public.shifts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS idx_shifts_active_date
  ON public.shifts (shift_date, user_id)
  WHERE is_active = true;

DROP POLICY IF EXISTS shifts_select ON public.shifts;
CREATE POLICY shifts_select ON public.shifts
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_user() AND user_id = auth.uid() AND is_active = true)
  );

-- 2. Soft-disable support on public.attendance_overrides
ALTER TABLE public.attendance_overrides
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

DROP POLICY IF EXISTS attendance_overrides_select ON public.attendance_overrides;
CREATE POLICY attendance_overrides_select ON public.attendance_overrides
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_user() AND user_id = auth.uid() AND is_active = true)
  );

-- 3. Update get_daily_attendance_summary() to ignore soft-disabled overrides
CREATE OR REPLACE FUNCTION public.get_daily_attendance_summary(
  p_start date,
  p_end date,
  p_user_id uuid DEFAULT NULL
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  work_date date,
  worked_minutes numeric,
  worked_hours numeric,
  derived_status text,
  day_credit numeric,
  multiplier numeric,
  is_override boolean,
  override_note text,
  has_open_log boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target_user uuid;
  v_half_mins numeric;
  v_full_mins numeric;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF p_start > p_end THEN
    RAISE EXCEPTION 'p_start must be <= p_end';
  END IF;

  IF public.is_admin() THEN
    v_target_user := p_user_id;
  ELSE
    v_target_user := auth.uid();
  END IF;

  SELECT half_day_min_hours * 60.0, full_day_min_hours * 60.0
  INTO v_half_mins, v_full_mins
  FROM public.studio_settings WHERE id = 1;

  v_half_mins := COALESCE(v_half_mins, 180.0);
  v_full_mins := COALESCE(v_full_mins, 360.0);

  RETURN QUERY
  WITH log_agg AS (
    SELECT
      tl.user_id,
      tl.work_date,
      COALESCE(SUM(
        GREATEST(0, (extract(epoch FROM (tl.clock_out - tl.clock_in)) / 60.0) - tl.break_mins)
      ) FILTER (WHERE tl.clock_out IS NOT NULL), 0) AS total_mins,
      bool_or(tl.clock_out IS NULL) AS open_flag
    FROM public.time_logs tl
    WHERE tl.work_date BETWEEN p_start AND p_end
      AND (v_target_user IS NULL OR tl.user_id = v_target_user)
    GROUP BY tl.user_id, tl.work_date
  ),
  ov_rows AS (
    SELECT ao.*
    FROM public.attendance_overrides ao
    WHERE ao.work_date BETWEEN p_start AND p_end
      AND ao.is_active = true
      AND (v_target_user IS NULL OR ao.user_id = v_target_user)
  ),
  keys AS (
    SELECT l.user_id, l.work_date FROM log_agg l
    UNION
    SELECT o.user_id, o.work_date FROM ov_rows o
  )
  SELECT
    k.user_id,
    p.full_name,
    k.work_date,
    round(COALESCE(l.total_mins, 0)::numeric, 2) AS worked_minutes,
    round((COALESCE(l.total_mins, 0) / 60.0)::numeric, 2) AS worked_hours,
    CASE
      WHEN o.id IS NOT NULL THEN o.status
      WHEN COALESCE(l.total_mins, 0) >= v_full_mins THEN 'present'
      WHEN COALESCE(l.total_mins, 0) >= v_half_mins THEN 'half_day'
      ELSE 'below_threshold'
    END AS derived_status,
    CASE
      WHEN o.id IS NOT NULL THEN o.day_credit
      WHEN COALESCE(l.total_mins, 0) >= v_full_mins THEN 1.00::numeric
      WHEN COALESCE(l.total_mins, 0) >= v_half_mins THEN 0.50::numeric
      ELSE 0.00::numeric
    END AS day_credit,
    COALESCE(o.multiplier, 1.00::numeric) AS multiplier,
    (o.id IS NOT NULL) AS is_override,
    o.note AS override_note,
    COALESCE(l.open_flag, false) AS has_open_log
  FROM keys k
  JOIN public.profiles p ON p.id = k.user_id
  LEFT JOIN log_agg l ON l.user_id = k.user_id AND l.work_date = k.work_date
  LEFT JOIN ov_rows o ON o.user_id = k.user_id AND o.work_date = k.work_date
  ORDER BY k.work_date DESC, p.full_name ASC;
END;
$$;

-- 4. Admin RPC: Upsert Attendance Override (supports zero-punch dates)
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

-- 5. Admin RPC: Soft-Clear Attendance Override (zero hard deletes)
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

-- 6. Admin RPC: Audited Time Log Edit / Close Unclosed Shift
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
      work_date = (p_clock_in AT TIME ZONE v_tz)::date,
      admin_note = v_merged_note,
      edited_by = auth.uid(),
      edited_at = now()
  WHERE id = p_time_log_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 7. Function Execute Permissions
REVOKE ALL ON FUNCTION public.get_daily_attendance_summary(date, date, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_attendance_override(uuid, date, text, numeric, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clear_attendance_override(uuid, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_edit_time_log(uuid, timestamptz, timestamptz, int, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_daily_attendance_summary(date, date, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_attendance_override(uuid, date, text, numeric, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_attendance_override(uuid, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_edit_time_log(uuid, timestamptz, timestamptz, int, text) TO authenticated;
