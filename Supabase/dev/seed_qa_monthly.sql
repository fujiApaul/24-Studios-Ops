-- ============================================================================
-- 24 Studios Ops — Monthly QA Seed Data (~45–50 Days, [QA_SEED] tagged)
-- File: supabase/dev/seed_qa_monthly.sql
-- ============================================================================
-- HOW TO RUN:
--   1. Open Supabase Dashboard -> SQL Editor -> New Query.
--   2. Paste this entire script and click "Run".
--   3. Safe to re-run anytime: removes prior [QA_SEED] rows first inside the
--      same transaction (trigger-safe order) so dates refresh dynamically
--      around studio_today() (Asia/Manila).
--   4. To remove all dummy rows later, run: supabase/dev/cleanup_qa_3weeks.sql
--
-- SAFETY GUARANTEES:
--   - Wrapped in a single transaction (BEGIN; ... COMMIT;).
--   - Deletes [QA_SEED] payroll_run_items & payroll_runs FIRST so 0008's
--     trg_guard_finalized_* triggers never block re-running.
--   - Deletes linked child orders (parent_order_id IS NOT NULL) BEFORE parent
--     orders to satisfy FK constraints cleanly.
--   - NEVER modifies/inserts/deletes auth.users, public.profiles,
--     public.studio_settings, public.packages, public.addons, public.backdrops,
--     public.promotions, or public.task_templates.
--   - Leaves template_id NULL on all [QA_SEED] tasks so "Load Today's Routines"
--     stays cleanly testable without uniq_template_scheduled_date collisions.
--   - Uses ORD-YYYYMMDD-9001..9499 (primary) and ORD-YYYYMMDD-9501..9899
--     (linked add-ons) so order numbers never collide with public.order_no_seq.
--   - Zero time-travel: every order has (created_at AT TIME ZONE tz)::date =
--     work_date and created_at <= now(); every payment has paid_at >=
--     orders.created_at, paid_at <= now(), and work_date = Manila date of paid_at.
--
-- NOTE (migration 0008+):
--   - If you manually finalized a non-[QA_SEED] payroll run overlapping the
--     seeded dates, delete that manual test run first before re-seeding.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_tz text := public.studio_tz();
  v_today date := public.studio_today();
  v_now timestamptz := now();
  v_today_start timestamptz;
  v_elapsed_today interval;
  v_curr_mon date;
  v_curr_month_1st date;
  v_prev_month_1st date;
  v_hist_start date;
  v_fin_start date;
  v_fin_end date;

  -- Active staff / admin lookups
  v_all_user_ids uuid[];
  v_admin_ids uuid[];
  v_staff_ids uuid[];
  v_user_count int;
  v_admin_id uuid;
  v_admin_name text;
  v_primary_staff_id uuid;
  v_secondary_staff_id uuid;
  v_open_log_user_id uuid;
  v_admin_stamp text;

  -- Catalog lookups
  v_quick_snap public.packages%ROWTYPE;
  v_solo_duo_pkg public.packages%ROWTYPE;
  v_group_pkg public.packages%ROWTYPE;
  v_bday_pkg public.packages%ROWTYPE;
  v_editing_addon public.addons%ROWTYPE;
  v_extra_pax_addon public.addons%ROWTYPE;
  v_extra_bd_addon public.addons%ROWTYPE;
  v_print_addon public.addons%ROWTYPE;
  v_fallback_addon public.addons%ROWTYPE;
  v_has_editing_addon boolean := false;
  v_has_extra_pax_addon boolean := false;
  v_has_extra_bd_addon boolean := false;
  v_has_print_addon boolean := false;
  v_has_fallback_addon boolean := false;
  v_backdrop_ids uuid[];
  v_bd_count int := 0;
  v_stu10 public.promotions%ROWTYPE;
  v_has_stu10 boolean := false;

  -- Primary order loop variables
  v_d date;
  v_isodow int;
  v_day_target int;
  v_j int;
  v_seq int := 0;
  v_roll int;
  v_u_idx int;
  v_uid uuid;
  v_creator_id uuid;
  v_work_date date;
  v_order_created_at timestamptz;
  v_session_date date;
  v_session_at timestamptz;
  v_order_id uuid;
  v_order_no text;
  v_cust_name text;
  v_booking_type text;
  v_pay_method text;
  v_bal_method text;
  v_pay_status text;
  v_total_pax int;
  v_eligible_heads int;
  v_id_verified boolean;
  v_subtotal numeric(10,2);
  v_discount numeric(10,2);
  v_total numeric(10,2);
  v_paid numeric(10,2);
  v_manual_disc numeric(10,2);
  v_void_reason text;
  v_voided_by uuid;
  v_voided_at timestamptz;
  v_notes text;
  v_pkg public.packages%ROWTYPE;
  v_use_pkg boolean;
  v_add_edit boolean;
  v_add_pax_qty int;
  v_add_bd_qty int;
  v_add_print_qty int;
  v_use_stu10 boolean;
  v_is_split_pay boolean;
  v_dep_ts timestamptz;
  v_bal_ts timestamptz;
  v_pay_ts timestamptz;
  v_bd_id uuid;
  v_bd_name text;
  v_bd_names text[];
  v_bd_limit int;
  v_bd_pick int;
  v_addon_lines text[];
  v_shoot_desc text;

  -- Captured non-voided primary shoot orders (for linked add-ons & Kanban)
  v_shoot_order_ids uuid[] := '{}';
  v_shoot_order_nos text[] := '{}';
  v_shoot_customers text[] := '{}';
  v_shoot_descs text[] := '{}';
  v_shoot_has_edit boolean[] := '{}';
  v_shoot_work_dates date[] := '{}';
  v_shoot_created_ats timestamptz[] := '{}';
  v_shoot_session_ats timestamptz[] := '{}';
  v_shoot_count int := 0;

  -- Linked add-on order loop variables
  v_link_indices int[] := '{}';
  v_link_total int := 0;
  v_child_idx int;
  v_parent_idx int;
  v_child_order_id uuid;
  v_child_order_no text;
  v_child_work_date date;
  v_child_created_at timestamptz;
  v_child_subtotal numeric(10,2);
  v_child_pay_method text;
  v_child_addon public.addons%ROWTYPE;
  v_child_qty int;
  v_extra_bd_id uuid;
  v_extra_bd_name text;

  -- Shift & Attendance variables
  v_offset int;
  v_shift_date date;
  v_start_t time;
  v_end_t time;
  v_role_label text;
  v_in_ts timestamptz;
  v_out_ts timestamptz;
  v_break int;
  v_edited_by uuid;
  v_edited_at timestamptz;
  v_log_note text;
  v_short_punches int := 0;
  v_edited_logs int := 0;

  -- Kanban variables
  v_so_idx int;
  v_k int;
  v_done_at timestamptz;
  v_due_at timestamptz;
  v_is_late boolean;
  v_task_assignee uuid;
  v_task_completer uuid;
  v_unassigned_daily_done int := 0;
  v_unassigned_shoot_done int := 0;

  -- Finalized payroll run variables
  v_fin_run_id uuid;
  v_fin_at timestamptz;
  v_half_mins numeric;
  v_full_mins numeric;

  -- Summary counters
  v_primary_orders_created int := 0;
  v_voided_orders_created int := 0;
  v_linked_addons_created int := 0;
  v_shifts_created int := 0;
  v_logs_created int := 0;
  v_overrides_created int := 0;
  v_adjustments_created int := 0;
  v_payroll_runs_created int := 0;
  v_tasks_created int := 0;

  -- Customer name pool
  v_customers text[] := ARRAY[
    'Alyssa Mendoza', 'Joshua Reyes', 'Clarisse Santos', 'Miguel Bautista',
    'Bianca Villanueva', 'Paolo Cruz', 'Andrea Garcia', 'Daniel Torres',
    'Tricia Flores', 'Kevin Ramos', 'Samantha Lopez', 'Rafael Aquino',
    'Janine Gonzales', 'Mark Navarro', 'Coleen Castillo', 'Bryan Rivera',
    'Denise Morales', 'Patrick De Leon', 'Hannah Mercado', 'Jerome Pascual',
    'Patricia Soriano', 'Carl Salazar', 'Mikhaela Castro', 'Gabriel Manalang',
    'Erika Santiago', 'Enzo Valenzuela', 'Rina Evangelista', 'Nathaniel Perez',
    'Bea Alonzo-Cruz', 'Theo Francisco', 'Kaye Del Rosario', 'Marco Gutierrez',
    'Lianne Bautista', 'Jared Ocampo', 'Camille Soriano', 'Anton Lim',
    'Micaela Dizon', 'Kurt Hernandez', 'Shaira Pineda', 'Nico Fernandez',
    'Isabel Chua', 'Vince Tolentino', 'Trina Macapagal', 'Gelo Sarmiento'
  ];

  -- Completed daily/ops task titles
  v_done_daily_titles text[] := ARRAY[
    'Opening Check: Lights, Camera & Tether',
    'Check Confirmed Bookings & Open Deposits',
    'Sanitize Props, Stools & Waiting Area',
    'Audit 24h Google Drive Soft-Copy Uploads',
    'Closing: Cash Drawer Count & Equipment Off',
    'Wipe seamless white backdrop roll',
    'Restock 4x6 photo paper & ribbon',
    'Charge remote shutter trigger batteries',
    'Organize graduation props & togas',
    'Clean vanity mirror & styling corner',
    'Verify printer color profile test strip',
    'Tidy cable trays around strobe stands'
  ];
BEGIN
  -- --------------------------------------------------------------------------
  -- 0. Trigger-Safe & FK-Safe Idempotent Pre-Cleanup ([QA_SEED] rows only)
  --    Delete payroll_run_items & payroll_runs FIRST so 0008 triggers do not
  --    block deleting adjustments, time_logs, or attendance_overrides.
  -- --------------------------------------------------------------------------
  DELETE FROM public.payroll_run_items
  WHERE run_id IN (
    SELECT id FROM public.payroll_runs WHERE notes LIKE '%[QA_SEED]%'
  );

  DELETE FROM public.payroll_runs
  WHERE notes LIKE '%[QA_SEED]%';

  DELETE FROM public.payroll_adjustments
  WHERE reason LIKE '%[QA_SEED]%';

  DELETE FROM public.tasks
  WHERE description LIKE '%[QA_SEED]%'
     OR order_id IN (
       SELECT id
       FROM public.orders
       WHERE notes LIKE '%[QA_SEED]%'
          OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
     );

  DELETE FROM public.order_payments
  WHERE order_id IN (
          SELECT id
          FROM public.orders
          WHERE notes LIKE '%[QA_SEED]%'
             OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
        )
     OR notes LIKE '%[QA_SEED]%';

  DELETE FROM public.order_promotions
  WHERE order_id IN (
    SELECT id
    FROM public.orders
    WHERE notes LIKE '%[QA_SEED]%'
       OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
  );

  DELETE FROM public.order_backdrops
  WHERE order_id IN (
    SELECT id
    FROM public.orders
    WHERE notes LIKE '%[QA_SEED]%'
       OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
  );

  DELETE FROM public.order_items
  WHERE order_id IN (
    SELECT id
    FROM public.orders
    WHERE notes LIKE '%[QA_SEED]%'
       OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
  );

  -- Child linked add-on orders BEFORE parent orders
  DELETE FROM public.orders
  WHERE parent_order_id IS NOT NULL
    AND (
      notes LIKE '%[QA_SEED]%'
      OR parent_order_id IN (SELECT id FROM public.orders WHERE notes LIKE '%[QA_SEED]%')
    );

  DELETE FROM public.orders
  WHERE notes LIKE '%[QA_SEED]%';

  DELETE FROM public.time_logs
  WHERE admin_note LIKE '%[QA_SEED]%';

  DELETE FROM public.attendance_overrides
  WHERE note LIKE '%[QA_SEED]%';

  DELETE FROM public.shifts
  WHERE notes LIKE '%[QA_SEED]%';

  -- --------------------------------------------------------------------------
  -- 1. Dynamic Date Windows & Catalog/Profile Lookups
  -- --------------------------------------------------------------------------
  v_today_start := (v_today::timestamp AT TIME ZONE v_tz);
  v_elapsed_today := GREATEST(v_now - v_today_start, interval '10 minutes');
  v_curr_mon := v_today - (extract(isodow FROM v_today)::int - 1);
  v_curr_month_1st := date_trunc('month', v_today)::date;
  v_prev_month_1st := (v_curr_month_1st - interval '1 month')::date;
  v_hist_start := LEAST(v_today - 42, v_prev_month_1st);

  -- Finalized historical cutoff is ALWAYS >= 16 days before v_today
  IF extract(day FROM v_today)::int <= 15 THEN
    v_fin_start := v_prev_month_1st;
    v_fin_end := v_prev_month_1st + 14;
  ELSE
    v_fin_start := v_prev_month_1st + 15;
    v_fin_end := v_curr_month_1st - 1;
  END IF;

  v_admin_stamp := to_char(v_now AT TIME ZONE v_tz, 'YYYY-MM-DD HH24:MI');

  SELECT array_agg(id ORDER BY role DESC, full_name ASC)
  INTO v_all_user_ids
  FROM public.profiles
  WHERE is_active = true;

  v_user_count := COALESCE(array_length(v_all_user_ids, 1), 0);
  IF v_user_count = 0 THEN
    RAISE EXCEPTION 'seed_qa_monthly.sql requires at least one active profile in public.profiles';
  END IF;

  SELECT COALESCE(array_agg(id ORDER BY full_name ASC), '{}')
  INTO v_admin_ids
  FROM public.profiles
  WHERE is_active = true AND role = 'admin';

  SELECT COALESCE(array_agg(id ORDER BY full_name ASC), '{}')
  INTO v_staff_ids
  FROM public.profiles
  WHERE is_active = true AND role = 'staff';

  v_admin_id := COALESCE(v_admin_ids[1], v_all_user_ids[1]);
  SELECT full_name INTO v_admin_name FROM public.profiles WHERE id = v_admin_id;
  v_primary_staff_id := COALESCE(v_staff_ids[1], v_all_user_ids[2], v_all_user_ids[1]);
  v_secondary_staff_id := COALESCE(v_staff_ids[2], v_admin_ids[2], v_admin_id);
  v_open_log_user_id := COALESCE(v_staff_ids[1], v_all_user_ids[2], v_all_user_ids[1]);

  IF NOT EXISTS (SELECT 1 FROM public.packages WHERE is_active = true) THEN
    RAISE EXCEPTION 'seed_qa_monthly.sql requires at least one active package in public.packages';
  END IF;

  SELECT * INTO v_quick_snap
  FROM public.packages
  WHERE is_active = true AND allow_promotions = false
  ORDER BY sort_order ASC, price ASC
  LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_quick_snap
    FROM public.packages
    WHERE is_active = true
    ORDER BY price ASC
    LIMIT 1;
  END IF;

  SELECT * INTO v_solo_duo_pkg
  FROM public.packages
  WHERE is_active = true AND allow_promotions = true AND category = 'solo_duo'
  ORDER BY sort_order ASC, price ASC
  LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_solo_duo_pkg
    FROM public.packages
    WHERE is_active = true
    ORDER BY sort_order ASC
    LIMIT 1;
  END IF;

  SELECT * INTO v_group_pkg
  FROM public.packages
  WHERE is_active = true AND allow_promotions = true AND category = 'group'
  ORDER BY sort_order ASC, price ASC
  LIMIT 1;
  IF NOT FOUND THEN
    v_group_pkg := v_solo_duo_pkg;
  END IF;

  SELECT * INTO v_bday_pkg
  FROM public.packages
  WHERE is_active = true AND allow_promotions = true AND category = 'birthday'
  ORDER BY sort_order ASC, price ASC
  LIMIT 1;
  IF NOT FOUND THEN
    v_bday_pkg := v_solo_duo_pkg;
  END IF;

  SELECT * INTO v_editing_addon
  FROM public.addons
  WHERE is_active = true AND requires_editing = true
  ORDER BY sort_order ASC
  LIMIT 1;
  v_has_editing_addon := FOUND;

  SELECT * INTO v_extra_pax_addon
  FROM public.addons
  WHERE is_active = true AND category = 'pax' AND name ILIKE '%pax%'
  ORDER BY sort_order ASC
  LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_extra_pax_addon
    FROM public.addons
    WHERE is_active = true AND category = 'pax'
    ORDER BY sort_order ASC
    LIMIT 1;
  END IF;
  v_has_extra_pax_addon := FOUND;

  SELECT * INTO v_extra_bd_addon
  FROM public.addons
  WHERE is_active = true AND category = 'photo_session' AND lower(name) LIKE '%backdrop%'
  ORDER BY sort_order ASC
  LIMIT 1;
  v_has_extra_bd_addon := FOUND;

  SELECT * INTO v_print_addon
  FROM public.addons
  WHERE is_active = true AND category = 'extra_prints'
  ORDER BY sort_order ASC
  LIMIT 1;
  v_has_print_addon := FOUND;

  SELECT * INTO v_fallback_addon
  FROM public.addons
  WHERE is_active = true
  ORDER BY sort_order ASC
  LIMIT 1;
  v_has_fallback_addon := FOUND;

  SELECT COALESCE(array_agg(id ORDER BY sort_order ASC), '{}')
  INTO v_backdrop_ids
  FROM public.backdrops
  WHERE is_active = true AND status <> 'out' AND backdrop_type = 'solid';
  v_bd_count := COALESCE(array_length(v_backdrop_ids, 1), 0);
  IF v_bd_count = 0 THEN
    SELECT COALESCE(array_agg(id ORDER BY sort_order ASC), '{}')
    INTO v_backdrop_ids
    FROM public.backdrops
    WHERE is_active = true AND status <> 'out';
    v_bd_count := COALESCE(array_length(v_backdrop_ids, 1), 0);
  END IF;

  SELECT * INTO v_stu10
  FROM public.promotions
  WHERE is_active = true AND (code = 'STU10' OR promo_type = 'percent_per_head')
  ORDER BY CASE WHEN code = 'STU10' THEN 0 ELSE 1 END
  LIMIT 1;
  v_has_stu10 := FOUND;

  -- --------------------------------------------------------------------------
  -- 2. Primary POS Orders (day-by-day v_hist_start .. v_today)
  --    Zero time-travel: orders.work_date = (created_at AT TIME ZONE tz)::date,
  --    paid_at >= created_at, paid_at <= now(), payment.work_date matches paid_at.
  -- --------------------------------------------------------------------------
  v_d := v_hist_start;
  WHILE v_d <= v_today LOOP
    v_isodow := extract(isodow FROM v_d)::int;

    IF v_isodow IN (5, 6, 7) THEN
      -- Fri/Sat/Sun: 3–5 primary orders/day
      v_day_target := 3 + ((extract(day FROM v_d)::int + v_isodow) % 3);
    ELSE
      -- Mon–Thu: 1–2 primary orders/day
      v_day_target := 1 + ((extract(day FROM v_d)::int + v_isodow) % 2);
    END IF;

    -- Ensure at least 3 orders today for lively Dashboard & Kanban views
    IF v_d = v_today AND v_day_target < 3 THEN
      v_day_target := 3;
    END IF;

    FOR v_j IN 1..v_day_target LOOP
      v_seq := v_seq + 1;
      v_roll := (v_seq * 37 + extract(day FROM v_d)::int * 13) % 100;
      v_cust_name := v_customers[((v_seq - 1) % array_length(v_customers, 1)) + 1];
      v_creator_id := v_all_user_ids[((v_seq - 1) % v_user_count) + 1];

      v_use_pkg := true;
      v_add_edit := false;
      v_add_pax_qty := 0;
      v_add_bd_qty := 0;
      v_add_print_qty := 0;
      v_use_stu10 := false;
      v_manual_disc := 0;
      v_is_split_pay := false;
      v_pay_status := 'paid';
      v_void_reason := NULL;
      v_voided_by := NULL;
      v_voided_at := NULL;
      v_eligible_heads := 0;
      v_id_verified := false;
      v_discount := 0;
      v_subtotal := 0;
      v_bd_names := '{}';
      v_addon_lines := '{}';
      v_bal_method := 'cash';

      -- Booking type & package mix (weekends heavier on Group/Birthday/Bookings)
      IF v_isodow IN (5, 6, 7) THEN
        IF v_roll < 35 THEN
          v_booking_type := 'booking';
          v_pkg := v_group_pkg;
          v_is_split_pay := true;
          v_add_pax_qty := CASE WHEN v_roll < 18 THEN 1 ELSE 0 END;
        ELSIF v_roll < 60 THEN
          v_booking_type := 'booking';
          v_pkg := v_bday_pkg;
          v_is_split_pay := true;
          v_add_bd_qty := CASE WHEN v_roll < 48 THEN 1 ELSE 0 END;
        ELSIF v_roll < 82 THEN
          v_booking_type := 'walk_in';
          v_pkg := v_solo_duo_pkg;
          v_add_edit := (v_seq % 3 = 0);
        ELSE
          v_booking_type := 'walk_in';
          v_pkg := v_quick_snap;
        END IF;
      ELSE
        IF v_roll < 32 THEN
          v_booking_type := 'walk_in';
          v_pkg := v_solo_duo_pkg;
          v_use_stu10 := true;
        ELSIF v_roll < 56 THEN
          v_booking_type := 'walk_in';
          v_pkg := v_quick_snap;
        ELSIF v_roll < 72 AND v_has_print_addon THEN
          v_booking_type := 'walk_in';
          v_use_pkg := false;
          v_add_print_qty := 2;
        ELSIF v_roll < 88 THEN
          v_booking_type := 'booking';
          v_pkg := v_solo_duo_pkg;
          v_is_split_pay := true;
        ELSE
          v_booking_type := 'walk_in';
          v_pkg := v_group_pkg;
          v_add_edit := true;
        END IF;
      END IF;

      -- Payment methods (natural GCash/Cash/Bank mix)
      IF v_seq % 10 IN (0, 3, 6, 8) THEN
        v_pay_method := 'e_wallet';
      ELSIF v_seq % 10 IN (1, 4, 7) THEN
        v_pay_method := 'cash';
      ELSIF v_seq % 10 IN (2, 5) THEN
        v_pay_method := 'bank';
      ELSE
        v_pay_method := 'card';
      END IF;

      IF v_is_split_pay THEN
        IF v_pay_method = 'cash' OR v_pay_method = 'card' THEN
          v_pay_method := 'e_wallet';
        END IF;
        IF v_seq % 3 = 0 THEN
          v_bal_method := 'cash';
        ELSIF v_seq % 3 = 1 THEN
          v_bal_method := 'e_wallet';
        ELSE
          v_bal_method := 'bank';
        END IF;
      END IF;

      -- Spread 5 voided orders across the 6-week span (avoid last 1 day)
      IF v_d < v_today - 1 AND v_voided_orders_created < 5 AND v_seq IN (11, 29, 47, 68, 86) THEN
        v_pay_status := 'voided';
        v_use_stu10 := false;
        v_is_split_pay := false;
        v_void_reason := format('[QA_SEED] Cancelled/duplicate QA order #%s', v_seq);
        v_voided_by := v_admin_id;
      END IF;

      -- Include 4 Admin Manual Discount orders (no order_promotions row)
      IF v_pay_status <> 'voided' AND v_use_pkg AND v_seq IN (15, 38, 61, 82) THEN
        v_use_stu10 := false;
        v_manual_disc := CASE WHEN v_seq IN (15, 61) THEN 100.00 ELSE 150.00 END;
        v_creator_id := v_admin_id;
      END IF;

      -- Compute strict zero-time-travel order/session timestamps
      IF v_is_split_pay AND v_d <= v_today - 3 THEN
        -- Order placed 1–3 days BEFORE session_at (clamped >= v_hist_start)
        v_session_date := v_d;
        v_work_date := GREATEST(v_hist_start, v_d - (1 + (v_seq % 3)));
        v_order_created_at := (v_work_date::timestamp + make_interval(hours => 10 + (v_j % 5), mins => (v_seq * 7) % 50)) AT TIME ZONE v_tz;
        v_session_at := (v_session_date::timestamp + make_interval(hours => 11 + (v_j % 6), mins => (v_j % 2) * 30)) AT TIME ZONE v_tz;
        v_dep_ts := LEAST(v_now, v_order_created_at + interval '3 minutes');
        v_bal_ts := LEAST(v_now, GREATEST(v_dep_ts + interval '2 minutes', v_session_at));
      ELSIF v_d = v_today THEN
        v_work_date := v_today;
        v_is_split_pay := false;
        v_order_created_at := v_today_start + (v_elapsed_today * LEAST(0.75::float8, 0.08::float8 + (v_j - 1) * 0.22::float8));
        v_session_at := v_order_created_at;
        v_pay_ts := v_order_created_at + ((v_now - v_order_created_at) * 0.20::float8);
      ELSE
        v_work_date := v_d;
        v_is_split_pay := false;
        v_order_created_at := (v_work_date::timestamp + make_interval(hours => 9 + ((v_j * 2) % 8), mins => (v_seq * 11) % 50)) AT TIME ZONE v_tz;
        v_session_at := v_order_created_at;
        v_pay_ts := LEAST(v_now, v_order_created_at + interval '2 minutes');
      END IF;

      -- Pax & subtotal
      IF v_use_pkg THEN
        v_total_pax := GREATEST(v_pkg.min_pax, LEAST(v_pkg.max_pax, CASE WHEN v_pkg.category = 'group' THEN 4 ELSE 2 END)) + v_add_pax_qty;
        v_subtotal := v_pkg.price;
      ELSE
        v_total_pax := 1;
      END IF;

      IF v_add_edit AND v_has_editing_addon THEN
        v_subtotal := v_subtotal + v_editing_addon.price;
        v_addon_lines := array_append(v_addon_lines, format('1x %s [EDITING]', v_editing_addon.name));
      END IF;
      IF v_add_pax_qty > 0 AND v_has_extra_pax_addon THEN
        v_subtotal := v_subtotal + (v_extra_pax_addon.price * v_add_pax_qty);
        v_addon_lines := array_append(v_addon_lines, format('%sx %s', v_add_pax_qty, v_extra_pax_addon.name));
      END IF;
      IF v_add_bd_qty > 0 AND v_has_extra_bd_addon THEN
        v_subtotal := v_subtotal + (v_extra_bd_addon.price * v_add_bd_qty);
        v_addon_lines := array_append(v_addon_lines, format('%sx %s', v_add_bd_qty, v_extra_bd_addon.name));
      END IF;
      IF v_add_print_qty > 0 AND v_has_print_addon THEN
        v_subtotal := v_subtotal + (v_print_addon.price * v_add_print_qty);
        v_addon_lines := array_append(v_addon_lines, format('%sx %s', v_add_print_qty, v_print_addon.name));
      END IF;

      IF v_subtotal = 0 THEN
        v_use_pkg := true;
        v_pkg := v_quick_snap;
        v_subtotal := v_pkg.price;
      END IF;

      -- Strictly respect allow_promotions = false (Quick Snap)
      IF v_use_stu10 AND v_use_pkg AND v_pkg.allow_promotions AND v_has_stu10 THEN
        v_eligible_heads := CASE WHEN v_total_pax >= 2 AND (v_seq % 2 = 0) THEN 1 ELSE GREATEST(1, v_total_pax - 1) END;
        v_eligible_heads := LEAST(v_eligible_heads, v_total_pax);
        v_id_verified := true;
        v_discount := round(v_pkg.price * (v_eligible_heads::numeric / v_total_pax::numeric) * (v_stu10.discount_value / 100.0), 2);
        v_discount := LEAST(v_discount, v_subtotal);
      ELSIF v_manual_disc > 0 THEN
        v_use_stu10 := false;
        v_discount := LEAST(v_manual_disc, v_subtotal - 50.00);
        v_discount := GREATEST(0, v_discount);
      ELSE
        v_use_stu10 := false;
        v_discount := 0;
      END IF;

      v_total := v_subtotal - v_discount;

      IF v_pay_status = 'voided' THEN
        v_paid := v_total;
        v_voided_at := LEAST(v_now, v_order_created_at + interval '35 minutes');
        v_voided_orders_created := v_voided_orders_created + 1;
      ELSE
        v_paid := v_total;
      END IF;

      v_order_no := 'ORD-' || to_char(v_work_date, 'YYYYMMDD') || '-' || lpad((9000 + v_seq)::text, 4, '0');
      v_notes := format(
        '[QA_SEED] %s order #%s%s',
        replace(v_booking_type, '_', '-'),
        v_seq,
        CASE WHEN v_manual_disc > 0 THEN ' (admin manual discount)' ELSE '' END
      );

      INSERT INTO public.orders (
        order_no, created_by, customer_name, booking_type, session_at,
        total_pax, eligible_heads, id_verified, payment_method, payment_status,
        subtotal_amount, discount_amount, total_amount, amount_paid,
        notes, void_reason, voided_by, voided_at,
        work_date, created_at
      )
      VALUES (
        v_order_no, v_creator_id, v_cust_name, v_booking_type, v_session_at,
        v_total_pax, v_eligible_heads, v_id_verified, v_pay_method, v_pay_status,
        v_subtotal, v_discount, v_total, v_paid,
        v_notes, v_void_reason, v_voided_by, v_voided_at,
        v_work_date, v_order_created_at
      )
      RETURNING id INTO v_order_id;

      v_primary_orders_created := v_primary_orders_created + 1;

      -- Order items
      IF v_use_pkg THEN
        INSERT INTO public.order_items (
          order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
        )
        VALUES (v_order_id, 'package', v_pkg.id, v_pkg.name, v_pkg.price, 1, v_pkg.price);
      END IF;
      IF v_add_edit AND v_has_editing_addon THEN
        INSERT INTO public.order_items (
          order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
        )
        VALUES (v_order_id, 'addon', v_editing_addon.id, v_editing_addon.name, v_editing_addon.price, 1, v_editing_addon.price);
      END IF;
      IF v_add_pax_qty > 0 AND v_has_extra_pax_addon THEN
        INSERT INTO public.order_items (
          order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
        )
        VALUES (v_order_id, 'addon', v_extra_pax_addon.id, v_extra_pax_addon.name, v_extra_pax_addon.price, v_add_pax_qty, v_extra_pax_addon.price * v_add_pax_qty);
      END IF;
      IF v_add_bd_qty > 0 AND v_has_extra_bd_addon THEN
        INSERT INTO public.order_items (
          order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
        )
        VALUES (v_order_id, 'addon', v_extra_bd_addon.id, v_extra_bd_addon.name, v_extra_bd_addon.price, v_add_bd_qty, v_extra_bd_addon.price * v_add_bd_qty);
      END IF;
      IF v_add_print_qty > 0 AND v_has_print_addon THEN
        INSERT INTO public.order_items (
          order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
        )
        VALUES (v_order_id, 'addon', v_print_addon.id, v_print_addon.name, v_print_addon.price, v_add_print_qty, v_print_addon.price * v_add_print_qty);
      END IF;

      -- Weighted backdrop picks (~60% top 3, ~30% middle, ~10% tail)
      IF v_use_pkg AND v_bd_count > 0 THEN
        v_bd_limit := CASE WHEN v_add_bd_qty > 0 THEN LEAST(v_bd_count, 2 + v_add_bd_qty) ELSE 1 END;
        FOR v_k IN 0..(v_bd_limit - 1) LOOP
          IF v_k = 0 THEN
            IF v_roll < 60 THEN
              v_bd_pick := 1 + ((v_seq + v_j) % LEAST(3, v_bd_count));
            ELSIF v_roll < 90 AND v_bd_count > 3 THEN
              v_bd_pick := 4 + ((v_seq + v_j) % GREATEST(1, LEAST(5, v_bd_count - 3)));
            ELSIF v_bd_count > 8 THEN
              v_bd_pick := 9 + ((v_seq + v_j) % (v_bd_count - 8));
            ELSE
              v_bd_pick := 1 + ((v_seq + v_j) % v_bd_count);
            END IF;
          ELSE
            v_bd_pick := 1 + ((v_seq + v_k * 3) % v_bd_count);
          END IF;

          v_bd_id := v_backdrop_ids[v_bd_pick];
          SELECT name INTO v_bd_name FROM public.backdrops WHERE id = v_bd_id;
          INSERT INTO public.order_backdrops (order_id, backdrop_id, backdrop_name_snapshot)
          VALUES (v_order_id, v_bd_id, v_bd_name)
          ON CONFLICT (order_id, backdrop_id) DO NOTHING;
          IF NOT (v_bd_name = ANY(v_bd_names)) THEN
            v_bd_names := array_append(v_bd_names, v_bd_name);
          END IF;
        END LOOP;
      END IF;

      -- Promotions (only when STU10 used; never on Quick Snap or manual discounts)
      IF v_use_stu10 THEN
        INSERT INTO public.order_promotions (
          order_id, promotion_id, promo_name_snapshot, promo_type_snapshot, discount_applied, freebie_snapshot
        )
        VALUES (v_order_id, v_stu10.id, v_stu10.name, v_stu10.promo_type, v_discount, NULL);
      END IF;

      -- Order payments (strict chronology: paid_at >= created_at, <= now())
      IF v_paid > 0 THEN
        IF v_is_split_pay AND v_pay_status = 'paid' AND v_paid > 300.00 THEN
          INSERT INTO public.order_payments (
            order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
          )
          VALUES (
            v_order_id, 300.00, v_pay_method, 'initial', v_creator_id,
            (v_dep_ts AT TIME ZONE v_tz)::date, v_dep_ts,
            '[QA_SEED] Reservation deposit'
          );
          INSERT INTO public.order_payments (
            order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
          )
          VALUES (
            v_order_id, v_paid - 300.00, v_bal_method, 'balance', v_creator_id,
            (v_bal_ts AT TIME ZONE v_tz)::date, v_bal_ts,
            '[QA_SEED] Session-day remaining balance'
          );
        ELSE
          INSERT INTO public.order_payments (
            order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
          )
          VALUES (
            v_order_id, v_paid, v_pay_method, 'initial', v_creator_id,
            (v_pay_ts AT TIME ZONE v_tz)::date, v_pay_ts,
            '[QA_SEED] Initial payment'
          );
        END IF;
      END IF;

      -- Capture non-voided package orders for shoot cards & linked add-ons
      IF v_pay_status <> 'voided' AND v_use_pkg THEN
        v_shoot_desc := concat_ws(
          E'\n',
          format(
            'Package: %s (%s mins · %s pax) | Prints: %s strips, %s polaroid, %s postcard',
            v_pkg.name, v_pkg.duration_mins, v_total_pax,
            v_pkg.included_strips, v_pkg.included_polaroids, v_pkg.included_postcards
          ),
          CASE WHEN v_pkg.perks_summary IS NOT NULL THEN 'Perks: ' || v_pkg.perks_summary END,
          CASE WHEN array_length(v_bd_names, 1) IS NOT NULL THEN 'Backdrops: ' || array_to_string(v_bd_names, ', ') END,
          CASE WHEN array_length(v_addon_lines, 1) IS NOT NULL THEN 'Add-ons: ' || array_to_string(v_addon_lines, ', ') END,
          '[QA_SEED] Linked POS shoot card'
        );

        v_shoot_order_ids := array_append(v_shoot_order_ids, v_order_id);
        v_shoot_order_nos := array_append(v_shoot_order_nos, v_order_no);
        v_shoot_customers := array_append(v_shoot_customers, v_cust_name);
        v_shoot_descs := array_append(v_shoot_descs, v_shoot_desc);
        v_shoot_has_edit := array_append(v_shoot_has_edit, v_add_edit AND v_has_editing_addon);
        v_shoot_work_dates := array_append(v_shoot_work_dates, v_work_date);
        v_shoot_created_ats := array_append(v_shoot_created_ats, v_order_created_at);
        v_shoot_session_ats := array_append(v_shoot_session_ats, v_session_at);
      END IF;
    END LOOP;

    v_d := v_d + 1;
  END LOOP;

  -- --------------------------------------------------------------------------
  -- 2a. Explicit Cross-Day Bookings (placed v_today - 3..-1, balance TODAY)
  --     Plus 5 Open Deposits booked v_today - 2..v_today for today/upcoming
  -- --------------------------------------------------------------------------
  FOR v_j IN 1..3 LOOP
    v_seq := v_seq + 1;
    v_work_date := v_today - (4 - v_j); -- v_today - 3, v_today - 2, v_today - 1
    v_order_created_at := (v_work_date::timestamp + make_interval(hours => 13 + v_j, mins => 15)) AT TIME ZONE v_tz;
    v_dep_ts := LEAST(v_now, v_order_created_at + interval '3 minutes');
    v_bal_ts := v_today_start + (v_elapsed_today * LEAST(0.90::float8, 0.30::float8 + v_j * 0.20::float8));
    v_session_at := v_bal_ts;

    IF v_j = 1 THEN
      v_pkg := v_group_pkg;
      v_pay_method := 'e_wallet';
      v_bal_method := 'cash';
    ELSIF v_j = 2 THEN
      v_pkg := v_bday_pkg;
      v_pay_method := 'bank';
      v_bal_method := 'e_wallet';
    ELSE
      v_pkg := v_solo_duo_pkg;
      v_pay_method := 'e_wallet';
      v_bal_method := 'cash';
    END IF;

    v_total_pax := GREATEST(v_pkg.min_pax, LEAST(v_pkg.max_pax, 2));
    v_subtotal := v_pkg.price;
    v_total := v_subtotal;
    v_paid := v_total;
    v_cust_name := v_customers[((v_seq - 1) % array_length(v_customers, 1)) + 1];
    v_order_no := 'ORD-' || to_char(v_work_date, 'YYYYMMDD') || '-' || lpad((9000 + v_seq)::text, 4, '0');

    INSERT INTO public.orders (
      order_no, created_by, customer_name, booking_type, session_at,
      total_pax, eligible_heads, id_verified, payment_method, payment_status,
      subtotal_amount, discount_amount, total_amount, amount_paid,
      notes, work_date, created_at
    )
    VALUES (
      v_order_no, v_primary_staff_id, v_cust_name, 'booking', v_session_at,
      v_total_pax, 0, false, v_pay_method, 'paid',
      v_subtotal, 0, v_total, v_paid,
      format('[QA_SEED] Cross-day booking #%s (deposit %s, balance today)', v_j, v_work_date),
      v_work_date, v_order_created_at
    )
    RETURNING id INTO v_order_id;
    v_primary_orders_created := v_primary_orders_created + 1;

    INSERT INTO public.order_items (
      order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
    )
    VALUES (v_order_id, 'package', v_pkg.id, v_pkg.name, v_pkg.price, 1, v_pkg.price);

    v_bd_names := '{}';
    IF v_bd_count > 0 THEN
      v_bd_id := v_backdrop_ids[1 + (v_j % LEAST(3, v_bd_count))];
      SELECT name INTO v_bd_name FROM public.backdrops WHERE id = v_bd_id;
      INSERT INTO public.order_backdrops (order_id, backdrop_id, backdrop_name_snapshot)
      VALUES (v_order_id, v_bd_id, v_bd_name)
      ON CONFLICT (order_id, backdrop_id) DO NOTHING;
      v_bd_names := array_append(v_bd_names, v_bd_name);
    END IF;

    IF v_paid > 300.00 THEN
      INSERT INTO public.order_payments (
        order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
      )
      VALUES (
        v_order_id, 300.00, v_pay_method, 'initial', v_primary_staff_id,
        (v_dep_ts AT TIME ZONE v_tz)::date, v_dep_ts,
        '[QA_SEED] Cross-day reservation deposit'
      );
      INSERT INTO public.order_payments (
        order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
      )
      VALUES (
        v_order_id, v_paid - 300.00, v_bal_method, 'balance', v_primary_staff_id,
        (v_bal_ts AT TIME ZONE v_tz)::date, v_bal_ts,
        '[QA_SEED] Cross-day remaining balance collected today'
      );
    ELSE
      INSERT INTO public.order_payments (
        order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
      )
      VALUES (
        v_order_id, v_paid, v_bal_method, 'initial', v_primary_staff_id,
        (v_bal_ts AT TIME ZONE v_tz)::date, v_bal_ts,
        '[QA_SEED] Cross-day full payment collected today'
      );
    END IF;

    v_shoot_desc := concat_ws(
      E'\n',
      format('Package: %s (%s mins · %s pax) | Prints: %s strips, %s polaroid, %s postcard',
        v_pkg.name, v_pkg.duration_mins, v_total_pax,
        v_pkg.included_strips, v_pkg.included_polaroids, v_pkg.included_postcards),
      CASE WHEN array_length(v_bd_names, 1) IS NOT NULL THEN 'Backdrops: ' || array_to_string(v_bd_names, ', ') END,
      '[QA_SEED] Cross-day settled booking shoot card'
    );
    v_shoot_order_ids := array_append(v_shoot_order_ids, v_order_id);
    v_shoot_order_nos := array_append(v_shoot_order_nos, v_order_no);
    v_shoot_customers := array_append(v_shoot_customers, v_cust_name);
    v_shoot_descs := array_append(v_shoot_descs, v_shoot_desc);
    v_shoot_has_edit := array_append(v_shoot_has_edit, false);
    v_shoot_work_dates := array_append(v_shoot_work_dates, v_work_date);
    v_shoot_created_ats := array_append(v_shoot_created_ats, v_order_created_at);
    v_shoot_session_ats := array_append(v_shoot_session_ats, v_session_at);
  END LOOP;

  -- 5 Open Deposits (booked v_today - 2..v_today for sessions today or +1..+5)
  FOR v_j IN 1..5 LOOP
    v_seq := v_seq + 1;
    CASE v_j
      WHEN 1 THEN v_work_date := v_today - 2; v_session_date := v_today;     v_pkg := v_group_pkg;    v_pay_method := 'e_wallet';
      WHEN 2 THEN v_work_date := v_today - 1; v_session_date := v_today + 1; v_pkg := v_bday_pkg;     v_pay_method := 'bank';
      WHEN 3 THEN v_work_date := v_today - 1; v_session_date := v_today + 2; v_pkg := v_solo_duo_pkg; v_pay_method := 'e_wallet';
      WHEN 4 THEN v_work_date := v_today;     v_session_date := v_today + 3; v_pkg := v_group_pkg;    v_pay_method := 'bank';
      ELSE        v_work_date := v_today;     v_session_date := v_today + 5; v_pkg := v_bday_pkg;     v_pay_method := 'e_wallet';
    END CASE;

    IF v_work_date = v_today THEN
      v_order_created_at := v_today_start + (v_elapsed_today * LEAST(0.85::float8, 0.25::float8 + (v_j - 4) * 0.30::float8));
      v_dep_ts := v_order_created_at + ((v_now - v_order_created_at) * 0.25::float8);
    ELSE
      v_order_created_at := (v_work_date::timestamp + make_interval(hours => 11 + v_j, mins => 10)) AT TIME ZONE v_tz;
      v_dep_ts := LEAST(v_now, v_order_created_at + interval '3 minutes');
    END IF;

    IF v_session_date = v_today THEN
      v_session_at := (v_today::timestamp + time '19:00') AT TIME ZONE v_tz;
    ELSE
      v_session_at := (v_session_date::timestamp + make_interval(hours => 13 + (v_j % 4))) AT TIME ZONE v_tz;
    END IF;

    v_total_pax := GREATEST(v_pkg.min_pax, LEAST(v_pkg.max_pax, 2));
    v_subtotal := v_pkg.price;
    v_total := v_subtotal;
    v_paid := GREATEST(0, LEAST(300.00, v_total - 50.00));
    v_cust_name := v_customers[((v_seq - 1) % array_length(v_customers, 1)) + 1];
    v_order_no := 'ORD-' || to_char(v_work_date, 'YYYYMMDD') || '-' || lpad((9000 + v_seq)::text, 4, '0');

    INSERT INTO public.orders (
      order_no, created_by, customer_name, booking_type, session_at,
      total_pax, eligible_heads, id_verified, payment_method, payment_status,
      subtotal_amount, discount_amount, total_amount, amount_paid,
      notes, work_date, created_at
    )
    VALUES (
      v_order_no, v_creator_id, v_cust_name, 'booking', v_session_at,
      v_total_pax, 0, false, v_pay_method, 'deposit',
      v_subtotal, 0, v_total, v_paid,
      format('[QA_SEED] Open deposit booking #%s (session %s)', v_j, v_session_date),
      v_work_date, v_order_created_at
    )
    RETURNING id INTO v_order_id;
    v_primary_orders_created := v_primary_orders_created + 1;

    INSERT INTO public.order_items (
      order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
    )
    VALUES (v_order_id, 'package', v_pkg.id, v_pkg.name, v_pkg.price, 1, v_pkg.price);

    v_bd_names := '{}';
    IF v_bd_count > 0 THEN
      v_bd_id := v_backdrop_ids[1 + (v_j % LEAST(3, v_bd_count))];
      SELECT name INTO v_bd_name FROM public.backdrops WHERE id = v_bd_id;
      INSERT INTO public.order_backdrops (order_id, backdrop_id, backdrop_name_snapshot)
      VALUES (v_order_id, v_bd_id, v_bd_name)
      ON CONFLICT (order_id, backdrop_id) DO NOTHING;
      v_bd_names := array_append(v_bd_names, v_bd_name);
    END IF;

    IF v_paid > 0 THEN
      INSERT INTO public.order_payments (
        order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
      )
      VALUES (
        v_order_id, v_paid, v_pay_method, 'initial', v_creator_id,
        (v_dep_ts AT TIME ZONE v_tz)::date, v_dep_ts,
        '[QA_SEED] Open booking reservation deposit'
      );
    END IF;

    v_shoot_desc := concat_ws(
      E'\n',
      format('Package: %s (%s mins · %s pax) | Prints: %s strips, %s polaroid, %s postcard',
        v_pkg.name, v_pkg.duration_mins, v_total_pax,
        v_pkg.included_strips, v_pkg.included_polaroids, v_pkg.included_postcards),
      CASE WHEN array_length(v_bd_names, 1) IS NOT NULL THEN 'Backdrops: ' || array_to_string(v_bd_names, ', ') END,
      '[QA_SEED] Open deposit booking shoot card'
    );
    v_shoot_order_ids := array_append(v_shoot_order_ids, v_order_id);
    v_shoot_order_nos := array_append(v_shoot_order_nos, v_order_no);
    v_shoot_customers := array_append(v_shoot_customers, v_cust_name);
    v_shoot_descs := array_append(v_shoot_descs, v_shoot_desc);
    v_shoot_has_edit := array_append(v_shoot_has_edit, false);
    v_shoot_work_dates := array_append(v_shoot_work_dates, v_work_date);
    v_shoot_created_ats := array_append(v_shoot_created_ats, v_order_created_at);
    v_shoot_session_ats := array_append(v_shoot_session_ats, v_session_at);
  END LOOP;

  v_shoot_count := COALESCE(array_length(v_shoot_order_ids, 1), 0);

  -- --------------------------------------------------------------------------
  -- 2b. 14 Linked Mid-Shoot Add-On Orders (ORD-YYYYMMDD-9501..9514)
  --     Includes historical, >=2 in last 7 days, and 1 today.
  -- --------------------------------------------------------------------------
  IF v_has_fallback_addon AND v_shoot_count > 0 THEN
    -- Select up to 11 historical parents spread evenly + 2 from recent days + 1 from today
    FOR v_k IN 1..LEAST(11, v_shoot_count) LOOP
      v_parent_idx := GREATEST(1, LEAST(v_shoot_count, ((v_k - 1) * GREATEST(1, (v_shoot_count - 9)) / 11) + 1));
      IF NOT (v_parent_idx = ANY(v_link_indices)) THEN
        v_link_indices := array_append(v_link_indices, v_parent_idx);
      END IF;
    END LOOP;

    -- Add up to 2 recent (v_today - 7 .. v_today - 1)
    FOR v_k IN REVERSE v_shoot_count..1 LOOP
      EXIT WHEN array_length(v_link_indices, 1) >= 13;
      IF v_shoot_work_dates[v_k] BETWEEN (v_today - 7) AND (v_today - 1)
         AND NOT (v_k = ANY(v_link_indices)) THEN
        v_link_indices := array_append(v_link_indices, v_k);
      END IF;
    END LOOP;

    -- Add 1 from today
    FOR v_k IN REVERSE v_shoot_count..1 LOOP
      EXIT WHEN array_length(v_link_indices, 1) >= 14;
      IF v_shoot_work_dates[v_k] = v_today
         AND NOT (v_k = ANY(v_link_indices)) THEN
        v_link_indices := array_append(v_link_indices, v_k);
      END IF;
    END LOOP;

    v_link_total := COALESCE(array_length(v_link_indices, 1), 0);

    FOR v_child_idx IN 1..v_link_total LOOP
      v_parent_idx := v_link_indices[v_child_idx];

      IF v_shoot_work_dates[v_parent_idx] = v_today THEN
        v_child_created_at := v_shoot_created_ats[v_parent_idx] + ((v_now - v_shoot_created_ats[v_parent_idx]) * 0.50::float8);
      ELSE
        v_child_created_at := LEAST(v_now, v_shoot_created_ats[v_parent_idx] + interval '20 minutes');
      END IF;
      v_child_work_date := (v_child_created_at AT TIME ZONE v_tz)::date;
      v_child_order_no := 'ORD-' || to_char(v_child_work_date, 'YYYYMMDD') || '-' || lpad((9500 + v_child_idx)::text, 4, '0');
      v_child_pay_method := CASE WHEN v_child_idx % 3 = 0 THEN 'e_wallet' ELSE 'cash' END;

      IF v_child_idx % 4 = 1 THEN
        IF v_has_print_addon THEN v_child_addon := v_print_addon; ELSE v_child_addon := v_fallback_addon; END IF;
        v_child_qty := 2;
      ELSIF v_child_idx % 4 = 2 THEN
        IF v_has_editing_addon THEN v_child_addon := v_editing_addon; ELSE v_child_addon := v_fallback_addon; END IF;
        v_child_qty := 1;
      ELSIF v_child_idx % 4 = 3 THEN
        IF v_has_extra_pax_addon THEN v_child_addon := v_extra_pax_addon; ELSE v_child_addon := v_fallback_addon; END IF;
        v_child_qty := 1;
      ELSE
        IF v_has_extra_bd_addon THEN v_child_addon := v_extra_bd_addon; ELSE v_child_addon := v_fallback_addon; END IF;
        v_child_qty := 1;
      END IF;

      v_child_subtotal := v_child_addon.price * v_child_qty;

      INSERT INTO public.orders (
        order_no, created_by, customer_name, booking_type, session_at,
        total_pax, eligible_heads, id_verified, payment_method, payment_status,
        subtotal_amount, discount_amount, total_amount, amount_paid,
        notes, work_date, created_at, parent_order_id
      )
      VALUES (
        v_child_order_no, v_primary_staff_id, v_shoot_customers[v_parent_idx],
        'walk_in', v_child_created_at,
        1, 0, false, v_child_pay_method, 'paid',
        v_child_subtotal, 0, v_child_subtotal, v_child_subtotal,
        format('[QA_SEED] Linked mid-shoot add-on order #%s', v_child_idx),
        v_child_work_date, v_child_created_at, v_shoot_order_ids[v_parent_idx]
      )
      RETURNING id INTO v_child_order_id;
      v_linked_addons_created := v_linked_addons_created + 1;

      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_child_order_id, 'addon', v_child_addon.id, v_child_addon.name,
        v_child_addon.price, v_child_qty, v_child_subtotal
      );

      -- Attach 1 non-duplicate extra backdrop on extra-backdrop add-ons (and last child)
      IF (v_child_idx % 4 = 0 OR v_child_idx = v_link_total) AND v_bd_count > 0 THEN
        v_extra_bd_id := NULL;
        SELECT b.id, b.name
        INTO v_extra_bd_id, v_extra_bd_name
        FROM public.backdrops b
        WHERE b.id = ANY(v_backdrop_ids)
          AND NOT EXISTS (
            SELECT 1 FROM public.order_backdrops ob
            WHERE ob.order_id = v_shoot_order_ids[v_parent_idx]
              AND ob.backdrop_id = b.id
          )
        ORDER BY b.sort_order ASC
        LIMIT 1;

        IF v_extra_bd_id IS NOT NULL THEN
          INSERT INTO public.order_backdrops (order_id, backdrop_id, backdrop_name_snapshot)
          VALUES (v_child_order_id, v_extra_bd_id, v_extra_bd_name)
          ON CONFLICT (order_id, backdrop_id) DO NOTHING;
        END IF;
      END IF;

      INSERT INTO public.order_payments (
        order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
      )
      VALUES (
        v_child_order_id, v_child_subtotal, v_child_pay_method, 'initial',
        v_primary_staff_id, v_child_work_date, v_child_created_at,
        format('[QA_SEED] Mid-shoot add-on payment #%s', v_child_idx)
      );
    END LOOP;
  END IF;

  -- --------------------------------------------------------------------------
  -- 3. Weekly Shifts (6 Weeks: v_curr_mon - 21 .. v_curr_mon + 13 + 1 deleted)
  -- --------------------------------------------------------------------------
  FOR v_offset IN -21..13 LOOP
    v_shift_date := v_curr_mon + v_offset;

    FOR v_u_idx IN 1..v_user_count LOOP
      v_uid := v_all_user_ids[v_u_idx];

      IF v_shift_date = v_today
         OR v_shift_date IN (v_curr_mon, v_curr_mon + 2, v_curr_mon + 4)
         OR ((v_offset + v_u_idx + 42) % 3 <> 0) THEN

        CASE ((v_offset + v_u_idx + 42) % 3)
          WHEN 0 THEN
            v_start_t := time '09:00';
            v_end_t := time '18:00';
            v_role_label := CASE WHEN v_uid = v_admin_id THEN 'Studio Manager' ELSE 'Front Desk & POS' END;
          WHEN 1 THEN
            v_start_t := time '10:00';
            v_end_t := time '19:00';
            v_role_label := 'Studio Photographer';
          ELSE
            v_start_t := time '13:00';
            v_end_t := time '21:00';
            v_role_label := 'Editor & Print QA';
        END CASE;

        INSERT INTO public.shifts (
          user_id, shift_date, start_time, end_time, role_label, notes, is_active, created_by
        )
        VALUES (
          v_uid, v_shift_date, v_start_t, v_end_t, v_role_label,
          format('[QA_SEED] %s scheduled shift', v_role_label),
          true, v_admin_id
        );
        v_shifts_created := v_shifts_created + 1;
      END IF;
    END LOOP;
  END LOOP;

  -- 1 soft-deleted shift to verify Staff RLS hides cancelled shifts
  INSERT INTO public.shifts (
    user_id, shift_date, start_time, end_time, role_label, notes, is_active, created_by
  )
  VALUES (
    v_primary_staff_id, v_curr_mon + 2, time '08:00', time '12:00',
    'Morning Coverage', '[QA_SEED] Cancelled coverage shift (soft-deleted)',
    false, v_admin_id
  );
  v_shifts_created := v_shifts_created + 1;

  -- --------------------------------------------------------------------------
  -- 4. Attendance Time Logs (v_hist_start .. v_today - 1) & 8 Overrides
  -- --------------------------------------------------------------------------
  v_d := v_hist_start;
  WHILE v_d <= (v_today - 1) LOOP
    FOR v_u_idx IN 1..v_user_count LOOP
      v_uid := v_all_user_ids[v_u_idx];

      -- Zero-punch paid_leave override days
      IF v_uid = v_primary_staff_id AND v_d IN (v_fin_start + 1, v_today - 12) THEN
        CONTINUE;
      END IF;

      -- Reserve v_today - 1 for the 1 unclosed prior-date shift
      IF v_uid = v_open_log_user_id AND v_d = (v_today - 1) THEN
        CONTINUE;
      END IF;

      v_edited_by := NULL;
      v_edited_at := NULL;
      v_break := 0;
      v_log_note := '[QA_SEED] Regular shift punch';

      -- 2 short (<3.0h) below-threshold punches
      IF v_uid = v_primary_staff_id AND v_short_punches < 2 AND v_d IN (v_fin_start + 3, v_today - 9) THEN
        v_short_punches := v_short_punches + 1;
        INSERT INTO public.time_logs (user_id, work_date, clock_in, clock_out, break_mins, source, admin_note)
        VALUES (
          v_uid, v_d,
          (v_d::timestamp + time '09:00') AT TIME ZONE v_tz,
          (v_d::timestamp + time '11:15') AT TIME ZONE v_tz,
          0, 'mobile', '[QA_SEED] Short errand punch (< 3.0h below threshold)'
        );
        v_logs_created := v_logs_created + 1;
        CONTINUE;

      -- Split-shift days (2 punches summing to 7.5h -> 1.00 day credit)
      ELSIF v_uid = v_primary_staff_id AND v_d IN (v_fin_start + 5, v_today - 14, v_today - 6) THEN
        INSERT INTO public.time_logs (user_id, work_date, clock_in, clock_out, break_mins, source, admin_note)
        VALUES (
          v_uid, v_d,
          (v_d::timestamp + time '09:00') AT TIME ZONE v_tz,
          (v_d::timestamp + time '12:30') AT TIME ZONE v_tz,
          0, 'web', '[QA_SEED] Split shift part 1'
        );
        INSERT INTO public.time_logs (user_id, work_date, clock_in, clock_out, break_mins, source, admin_note)
        VALUES (
          v_uid, v_d,
          (v_d::timestamp + time '14:00') AT TIME ZONE v_tz,
          (v_d::timestamp + time '18:00') AT TIME ZONE v_tz,
          0, 'mobile', '[QA_SEED] Split shift part 2'
        );
        v_logs_created := v_logs_created + 2;
        CONTINUE;

      -- 3 audited admin-edited logs
      ELSIF v_uid = v_primary_staff_id AND v_edited_logs < 3 AND v_d IN (v_fin_start + 8, v_today - 11, v_today - 3) THEN
        v_edited_logs := v_edited_logs + 1;
        v_in_ts := (v_d::timestamp + time '09:30') AT TIME ZONE v_tz;
        v_out_ts := (v_d::timestamp + time '17:45') AT TIME ZONE v_tz;
        v_edited_by := v_admin_id;
        v_edited_at := LEAST(v_now, v_out_ts + interval '2 hours');
        v_log_note := format(
          '[%s PHT · %s] [QA_SEED] Adjusted clock-out per studio CCTV log',
          v_admin_stamp,
          COALESCE(NULLIF(trim(v_admin_name), ''), 'Admin')
        );

      -- Natural mix of 60m break full days, half days, and rest days
      ELSIF (extract(doy FROM v_d)::int + v_u_idx) % 7 = 0 THEN
        CONTINUE;
      ELSIF (extract(doy FROM v_d)::int + v_u_idx) % 5 = 0 THEN
        v_in_ts := (v_d::timestamp + time '09:00') AT TIME ZONE v_tz;
        v_out_ts := (v_d::timestamp + time '13:00') AT TIME ZONE v_tz;
        v_log_note := '[QA_SEED] Half-day morning shift';
      ELSIF (extract(doy FROM v_d)::int + v_u_idx) % 4 = 0 THEN
        v_in_ts := (v_d::timestamp + time '09:00') AT TIME ZONE v_tz;
        v_out_ts := (v_d::timestamp + time '18:00') AT TIME ZONE v_tz;
        v_break := 60;
        v_log_note := '[QA_SEED] Full shift with 60m unpaid break';
      ELSE
        v_in_ts := (v_d::timestamp + make_interval(hours => 9 + (v_u_idx % 2))) AT TIME ZONE v_tz;
        v_out_ts := (v_d::timestamp + make_interval(hours => 17 + (v_u_idx % 2), mins => 30)) AT TIME ZONE v_tz;
      END IF;

      INSERT INTO public.time_logs (
        user_id, work_date, clock_in, clock_out, break_mins, source,
        admin_note, edited_by, edited_at
      )
      VALUES (
        v_uid, v_d, v_in_ts, v_out_ts, v_break,
        CASE WHEN extract(day FROM v_d)::int % 2 = 0 THEN 'web' ELSE 'mobile' END,
        v_log_note, v_edited_by, v_edited_at
      );
      v_logs_created := v_logs_created + 1;
    END LOOP;

    v_d := v_d + 1;
  END LOOP;

  -- Exactly 1 unclosed prior-date shift on v_today - 1 (outside finalized cutoff)
  IF NOT EXISTS (
    SELECT 1 FROM public.time_logs
    WHERE user_id = v_open_log_user_id AND clock_out IS NULL
  ) THEN
    INSERT INTO public.time_logs (
      user_id, work_date, clock_in, clock_out, break_mins, source, admin_note
    )
    VALUES (
      v_open_log_user_id,
      v_today - 1,
      ((v_today - 1)::timestamp + time '10:00') AT TIME ZONE v_tz,
      NULL,
      0,
      'mobile',
      '[QA_SEED] Unclosed prior-date shift for payroll blocker QA'
    );
    v_logs_created := v_logs_created + 1;
  END IF;

  -- 8 Attendance Overrides (4 inside finalized cutoff, 4 in open period)
  INSERT INTO public.attendance_overrides (
    user_id, work_date, status, day_credit, multiplier, note, is_active, updated_by
  )
  VALUES
    -- Inside finalized cutoff (v_fin_start .. v_fin_end)
    (v_primary_staff_id,   v_fin_start + 1,  'paid_leave', 1.00, 1.00, '[QA_SEED] Approved paid leave (zero-punch day)', true, v_admin_id),
    (v_primary_staff_id,   v_fin_start + 6,  'holiday',    1.00, 1.30, '[QA_SEED] Special non-working holiday duty (1.30x)', true, v_admin_id),
    (v_admin_id,           v_fin_start + 10, 'holiday',    1.00, 2.00, '[QA_SEED] Regular holiday duty (2.00x)', true, v_admin_id),
    (v_secondary_staff_id, v_fin_start + 12, 'absent',     0.00, 1.00, '[QA_SEED] Soft-cleared historical override', false, v_admin_id),
    -- Inside open period (v_today - 12 .. v_today - 4)
    (v_primary_staff_id,   v_today - 12,     'paid_leave', 1.00, 1.00, '[QA_SEED] Approved paid leave (zero-punch day)', true, v_admin_id),
    (v_primary_staff_id,   v_today - 10,     'holiday',    1.00, 1.30, '[QA_SEED] Special holiday duty (1.30x)', true, v_admin_id),
    (v_primary_staff_id,   v_today - 7,      'half_day',   0.50, 1.00, '[QA_SEED] Approved half-day override', true, v_admin_id),
    (v_primary_staff_id,   v_today - 4,      'absent',     0.00, 1.00, '[QA_SEED] Soft-cleared override (is_active = false)', false, v_admin_id)
  ON CONFLICT (user_id, work_date) DO NOTHING;

  SELECT count(*)::int INTO v_overrides_created
  FROM public.attendance_overrides
  WHERE note LIKE '%[QA_SEED]%';

  -- --------------------------------------------------------------------------
  -- 4b. 12 Payroll Adjustments (10 active + 2 soft-voided)
  --     Inserted BEFORE Section 6's finalized payroll run.
  -- --------------------------------------------------------------------------
  INSERT INTO public.payroll_adjustments (
    user_id, effective_date, type, amount, reason, is_active, created_by
  )
  VALUES
    -- Inside finalized cutoff (v_fin_start .. v_fin_end)
    (v_primary_staff_id,   v_fin_start + 2,  'bonus',          350.00, '[QA_SEED] Weekend peak shoot bonus', true, v_admin_id),
    (v_primary_staff_id,   v_fin_start + 7,  'overtime',       240.00, '[QA_SEED] Extended closing group shoot', true, v_admin_id),
    (v_secondary_staff_id, v_fin_start + 9,  'reimbursement',  185.00, '[QA_SEED] Studio gaffer tape reimbursement', true, v_admin_id),
    (v_primary_staff_id,   v_fin_start + 11, 'late_deduction', 100.00, '[QA_SEED] Late arrival adjustment', true, v_admin_id),
    -- Inside open period (v_today - 13 .. v_today - 3)
    (v_primary_staff_id,   v_today - 13,     'commission',     300.00, '[QA_SEED] Group package upsell commission', true, v_admin_id),
    (v_secondary_staff_id, v_today - 11,     'bonus',          250.00, '[QA_SEED] Same-day editing turnaround bonus', true, v_admin_id),
    (v_primary_staff_id,   v_today - 9,      'overtime',       200.00, '[QA_SEED] Late evening backdrop swap overtime', true, v_admin_id),
    (v_secondary_staff_id, v_today - 8,      'reimbursement',  160.00, '[QA_SEED] Prop battery pack reimbursement', true, v_admin_id),
    (v_primary_staff_id,   v_today - 5,      'cash_advance',   500.00, '[QA_SEED] Mid-cutoff cash advance', true, v_admin_id),
    (v_admin_id,           v_today - 4,      'bonus',          400.00, '[QA_SEED] Holiday studio operations bonus', true, v_admin_id);

  INSERT INTO public.payroll_adjustments (
    user_id, effective_date, type, amount, reason, is_active, created_by,
    voided_by, voided_at, void_reason
  )
  VALUES
    (v_primary_staff_id, v_fin_start + 4, 'bonus', 150.00,
      '[QA_SEED] Duplicate historical bonus (soft-voided)',
      false, v_admin_id, v_admin_id, LEAST(v_now, ((v_fin_start + 5)::timestamp + time '16:00') AT TIME ZONE v_tz),
      '[QA_SEED] Entered twice during cutoff review'),
    (v_primary_staff_id, v_today - 3, 'bonus', 200.00,
      '[QA_SEED] Duplicate current bonus (soft-voided)',
      false, v_admin_id, v_admin_id, v_now - interval '1 day',
      '[QA_SEED] Entered twice');

  v_adjustments_created := 12;

  -- --------------------------------------------------------------------------
  -- 5. Hybrid Kanban Tasks (Calm Active Board + ~68 Completed + 2 Archived)
  -- --------------------------------------------------------------------------
  -- 5a. 8 Active Shoot Cards (overdue, amber <4h, today, upcoming, unassigned)
  IF v_shoot_count > 0 THEN
    FOR v_k IN 1..LEAST(8, v_shoot_count) LOOP
      v_so_idx := v_shoot_count - LEAST(8, v_shoot_count) + v_k;

      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        format('%s — %s', v_shoot_order_nos[v_so_idx], v_shoot_customers[v_so_idx]),
        v_shoot_descs[v_so_idx],
        'shoot',
        CASE v_k
          WHEN 1 THEN 'editing'
          WHEN 2 THEN 'ready_pickup'
          WHEN 3 THEN 'queued'
          WHEN 4 THEN 'shooting'
          WHEN 5 THEN 'editing'
          WHEN 6 THEN 'printing_qa'
          ELSE 'queued'
        END,
        CASE WHEN v_k IN (1, 5) OR v_shoot_has_edit[v_so_idx] THEN 'urgent' ELSE 'normal' END,
        CASE v_k
          WHEN 1 THEN v_today - 1
          WHEN 2 THEN v_today - 1
          WHEN 3 THEN v_today
          WHEN 4 THEN v_today
          WHEN 5 THEN v_today
          WHEN 6 THEN v_today + 1
          WHEN 7 THEN v_today + 2
          ELSE v_today + 4
        END,
        NULL,
        v_shoot_order_ids[v_so_idx],
        CASE v_k
          WHEN 1 THEN v_primary_staff_id
          WHEN 2 THEN v_primary_staff_id
          WHEN 3 THEN NULL
          WHEN 4 THEN v_primary_staff_id
          WHEN 5 THEN v_admin_id
          WHEN 6 THEN v_secondary_staff_id
          WHEN 7 THEN NULL
          ELSE v_admin_id
        END,
        CASE v_k
          WHEN 1 THEN 'in_progress'
          WHEN 2 THEN 'ready_review'
          WHEN 3 THEN 'todo'
          WHEN 4 THEN 'in_progress'
          WHEN 5 THEN 'in_progress'
          WHEN 6 THEN 'in_progress'
          ELSE 'todo'
        END,
        v_k * 100,
        CASE v_k
          WHEN 1 THEN v_now - interval '3 hours'
          WHEN 2 THEN v_now + interval '2 hours 15 minutes'
          WHEN 3 THEN v_now + interval '20 hours'
          WHEN 4 THEN v_now + interval '18 hours'
          WHEN 5 THEN v_now + interval '16 hours'
          WHEN 6 THEN ((v_today + 2)::timestamp + time '14:00') AT TIME ZONE v_tz
          WHEN 7 THEN ((v_today + 3)::timestamp + time '15:00') AT TIME ZONE v_tz
          ELSE ((v_today + 5)::timestamp + time '11:00') AT TIME ZONE v_tz
        END,
        NULL, NULL, false, v_admin_id
      );
      v_tasks_created := v_tasks_created + 1;
    END LOOP;
  END IF;

  -- 5b. 8 Active Daily & Ops Cards (template_id IS NULL)
  INSERT INTO public.tasks (
    title, description, task_type, shoot_stage, priority,
    scheduled_date, template_id, order_id, assignee_id, status,
    position, due_at, is_archived, created_by
  )
  VALUES
    ('Restock 4x6 photo paper roll', 'Replace depleted matte roll in Printer 1 before weekend bookings. [QA_SEED]', 'ops', NULL, 'urgent',
      v_today - 2, NULL, NULL, v_primary_staff_id, 'todo', 100, NULL, false, v_admin_id),
    ('Replace frayed shutter remote cable', 'Test backup cable on main camera tether setup. [QA_SEED]', 'ops', NULL, 'normal',
      v_today - 1, NULL, NULL, v_admin_id, 'in_progress', 200, NULL, false, v_admin_id),
    ('Opening Check: Studio Lighting & Strobe Test', 'Verify main key light, fill diffuser, and trigger batteries. [QA_SEED]', 'daily', NULL, 'urgent',
      v_today, NULL, NULL, v_primary_staff_id, 'in_progress', 300, NULL, false, v_admin_id),
    ('Sanitize props, eyeglasses & waiting stools', 'Wipe high-touch items between sessions. [QA_SEED]', 'daily', NULL, 'normal',
      v_today, NULL, NULL, NULL, 'todo', 400, NULL, false, v_admin_id),
    ('Refill tissue, sanitizer & lint rollers', 'Front desk and vanity station restock. [QA_SEED]', 'ops', NULL, 'normal',
      v_today, NULL, NULL, NULL, 'todo', 500, NULL, false, v_admin_id),
    ('Reconcile yesterday GCash deposit screenshots', 'Cross-check reference IDs against POS Open Deposits. [QA_SEED]', 'ops', NULL, 'normal',
      v_today, NULL, NULL, v_admin_id, 'ready_review', 600, NULL, false, v_admin_id),
    ('Prep seasonal backdrop rack inspection', 'Check brackets and steam wrinkles on velvet backdrop. [QA_SEED]', 'ops', NULL, 'normal',
      v_today + 2, NULL, NULL, v_primary_staff_id, 'todo', 700, NULL, false, v_admin_id),
    ('Order extra polaroid film packs', 'Check inventory count before next week promo push. [QA_SEED]', 'ops', NULL, 'low',
      v_today + 4, NULL, NULL, v_secondary_staff_id, 'todo', 800, NULL, false, v_admin_id);
  v_tasks_created := v_tasks_created + 8;

  -- 5c. 5 Completed Tasks TODAY (Daily Progress Strip)
  FOR v_k IN 1..5 LOOP
    v_uid := v_all_user_ids[((v_k - 1) % v_user_count) + 1];
    v_done_at := v_today_start + (v_elapsed_today * (v_k::float8 / 6.0::float8));

    IF v_k <= 3 THEN
      IF v_k = 2 THEN
        v_task_assignee := NULL;
        v_task_completer := v_primary_staff_id;
        v_unassigned_daily_done := v_unassigned_daily_done + 1;
      ELSE
        v_task_assignee := v_uid;
        v_task_completer := v_uid;
      END IF;

      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        v_done_daily_titles[v_k],
        CASE WHEN v_k = 2
             THEN 'Completed unassigned routine task today. [QA_SEED]'
             ELSE format('Completed routine task #%s today. [QA_SEED]', v_k)
        END,
        'daily', NULL, 'normal',
        v_today, NULL, NULL, v_task_assignee, 'done',
        v_k * 50, NULL, v_done_at, v_task_completer, false, v_admin_id
      );
    ELSE
      -- Pick today's/recent orders right before Section 2a's 8 rows (v_shoot_count - 10, -9)
      -- to avoid inflating turnaround metrics with multi-week historical orders
      v_so_idx := GREATEST(1, v_shoot_count - 14 + v_k);
      v_done_at := LEAST(v_now, v_today_start + (v_elapsed_today * (v_k::float8 / 6.0::float8)));
      IF v_done_at <= v_shoot_created_ats[v_so_idx] THEN
        v_done_at := LEAST(
          v_now,
          v_shoot_created_ats[v_so_idx] + GREATEST(interval '1 second', (v_now - v_shoot_created_ats[v_so_idx]) * 0.75::float8)
        );
      END IF;

      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        format('%s — %s', v_shoot_order_nos[v_so_idx], v_shoot_customers[v_so_idx]),
        v_shoot_descs[v_so_idx],
        'shoot', 'ready_pickup', 'normal',
        v_today, NULL, v_shoot_order_ids[v_so_idx], v_uid, 'done',
        v_k * 50, v_shoot_created_ats[v_so_idx] + interval '24 hours',
        v_done_at, v_uid, false, v_admin_id
      );
    END IF;
    v_tasks_created := v_tasks_created + 1;
  END LOOP;

  -- 5d. 63 Historical Completed Tasks across v_hist_start .. v_today - 1 (68 total done)
  FOR v_k IN 1..63 LOOP
    v_uid := v_all_user_ids[((v_k - 1) % v_user_count) + 1];

    IF v_k % 3 = 0 AND v_shoot_count > 11 THEN
      -- Strictly increasing spread across 1 .. (v_shoot_count - 11) using v_k / 3 (1..21)
      -- so every historical completed shoot links to a unique non-active order
      v_so_idx := LEAST(
        GREATEST(1, v_shoot_count - 11),
        1 + (((v_k / 3) - 1) * GREATEST(1, v_shoot_count - 12)) / 20
      );
      v_due_at := v_shoot_created_ats[v_so_idx] + interval '24 hours';
      v_is_late := (v_k % 18 = 0) AND (v_shoot_created_ats[v_so_idx] + interval '26 hours' <= v_now);

      IF v_is_late THEN
        v_done_at := LEAST(v_now, v_shoot_created_ats[v_so_idx] + make_interval(hours => 25 + (v_k % 5)));
      ELSE
        v_done_at := LEAST(v_now, v_shoot_created_ats[v_so_idx] + make_interval(hours => 2 + (v_k % 20)));
      END IF;

      -- Ensure strictly completed_at > orders.created_at
      IF v_done_at <= v_shoot_created_ats[v_so_idx] THEN
        v_done_at := v_shoot_created_ats[v_so_idx] + interval '15 minutes';
      END IF;

      IF v_unassigned_shoot_done < 2 THEN
        v_task_assignee := NULL;
        v_task_completer := v_primary_staff_id;
        v_unassigned_shoot_done := v_unassigned_shoot_done + 1;
      ELSE
        v_task_assignee := v_uid;
        v_task_completer := v_uid;
      END IF;

      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        format('%s — %s', v_shoot_order_nos[v_so_idx], v_shoot_customers[v_so_idx]),
        v_shoot_descs[v_so_idx],
        'shoot', 'ready_pickup',
        CASE WHEN v_shoot_has_edit[v_so_idx] THEN 'urgent' ELSE 'normal' END,
        v_shoot_work_dates[v_so_idx], NULL, v_shoot_order_ids[v_so_idx],
        v_task_assignee, 'done',
        1000 + v_k, v_due_at, v_done_at, v_task_completer, false, v_admin_id
      );
    ELSE
      v_work_date := LEAST(v_today - 1, v_hist_start + ((v_k * 3) % GREATEST(1, (v_today - 1) - v_hist_start + 1)));
      v_done_at := LEAST(v_now, (v_work_date::timestamp + make_interval(hours => 11 + (v_k % 8), mins => (v_k * 7) % 50)) AT TIME ZONE v_tz);

      IF v_unassigned_daily_done < 2 THEN
        v_task_assignee := NULL;
        v_task_completer := v_primary_staff_id;
        v_unassigned_daily_done := v_unassigned_daily_done + 1;
      ELSE
        v_task_assignee := v_uid;
        v_task_completer := v_uid;
      END IF;

      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        v_done_daily_titles[((v_k - 1) % array_length(v_done_daily_titles, 1)) + 1],
        format('Historical completed checklist item #%s. [QA_SEED]', v_k),
        CASE WHEN v_k % 2 = 0 THEN 'daily' ELSE 'ops' END,
        NULL,
        CASE WHEN v_k % 5 = 0 THEN 'urgent' ELSE 'normal' END,
        v_work_date, NULL, NULL, v_task_assignee, 'done',
        1000 + v_k, NULL, v_done_at, v_task_completer, false, v_admin_id
      );
    END IF;
    v_tasks_created := v_tasks_created + 1;
  END LOOP;

  -- 5e. 2 Soft-Archived Tasks (hidden from Active Board & Completed Log)
  INSERT INTO public.tasks (
    title, description, task_type, shoot_stage, priority,
    scheduled_date, template_id, order_id, assignee_id, status,
    position, completed_at, completed_by, is_archived, archived_at, archived_by, created_by
  )
  VALUES
    ('Old test flyer layout draft', 'Soft-archived ops task. [QA_SEED]', 'ops', NULL, 'low',
      v_today - 5, NULL, NULL, v_admin_id, 'todo',
      9000, NULL, NULL, true, v_now - interval '2 days', v_admin_id, v_admin_id),
    ('Superseded closing checklist test', 'Soft-archived completed task. [QA_SEED]', 'daily', NULL, 'normal',
      v_today - 8, NULL, NULL, v_primary_staff_id, 'done',
      9100, LEAST(v_now, ((v_today - 8)::timestamp + time '18:00') AT TIME ZONE v_tz), v_primary_staff_id,
      true, v_now - interval '2 days', v_admin_id, v_admin_id);
  v_tasks_created := v_tasks_created + 2;

  -- --------------------------------------------------------------------------
  -- 6. Historical Finalized Payroll Run (v_fin_start .. v_fin_end)
  --    Inserted LAST so all logs/overrides/adjustments exist before 0008's
  --    trg_guard_finalized_* triggers lock that period. Computes snapshots
  --    inline using the exact same formula as get_daily_attendance_summary()
  --    because auth.uid() is NULL in the Supabase SQL Editor.
  -- --------------------------------------------------------------------------
  IF NOT EXISTS (
    SELECT 1
    FROM public.payroll_runs r
    WHERE daterange(r.period_start, r.period_end, '[]') && daterange(v_fin_start, v_fin_end, '[]')
  ) THEN
    SELECT half_day_min_hours * 60.0, full_day_min_hours * 60.0
    INTO v_half_mins, v_full_mins
    FROM public.studio_settings
    WHERE id = 1;

    v_half_mins := COALESCE(v_half_mins, 180.0);
    v_full_mins := COALESCE(v_full_mins, 360.0);
    v_fin_at := LEAST(v_now, ((v_fin_end + 2)::timestamp + time '18:00') AT TIME ZONE v_tz);

    INSERT INTO public.payroll_runs (
      period_start, period_end, status, notes, finalized_by, finalized_at
    )
    VALUES (
      v_fin_start,
      v_fin_end,
      'finalized',
      '[QA_SEED] Historical finalized cutoff',
      v_admin_id,
      v_fin_at
    )
    RETURNING id INTO v_fin_run_id;

    INSERT INTO public.payroll_run_items (
      run_id, user_id, daily_rate_snapshot,
      full_days_count, half_days_count, override_days_count,
      paid_days_total, total_worked_hours,
      base_pay, additions_total, deductions_total, net_estimated_pay
    )
    WITH log_agg AS (
      SELECT
        tl.user_id,
        tl.work_date,
        COALESCE(SUM(
          GREATEST(0, (extract(epoch FROM (tl.clock_out - tl.clock_in)) / 60.0) - tl.break_mins)
        ) FILTER (WHERE tl.clock_out IS NOT NULL), 0) AS total_mins
      FROM public.time_logs tl
      WHERE tl.work_date BETWEEN v_fin_start AND v_fin_end
      GROUP BY tl.user_id, tl.work_date
    ),
    ov_rows AS (
      SELECT ao.*
      FROM public.attendance_overrides ao
      WHERE ao.work_date BETWEEN v_fin_start AND v_fin_end
        AND ao.is_active = true
    ),
    keys AS (
      SELECT l.user_id, l.work_date FROM log_agg l
      UNION
      SELECT o.user_id, o.work_date FROM ov_rows o
    ),
    daily_summary AS (
      SELECT
        k.user_id,
        round((COALESCE(l.total_mins, 0) / 60.0)::numeric, 2) AS worked_hours,
        CASE
          WHEN o.id IS NOT NULL THEN o.day_credit
          WHEN COALESCE(l.total_mins, 0) >= v_full_mins THEN 1.00::numeric
          WHEN COALESCE(l.total_mins, 0) >= v_half_mins THEN 0.50::numeric
          ELSE 0.00::numeric
        END AS day_credit,
        COALESCE(o.multiplier, 1.00::numeric) AS multiplier,
        (o.id IS NOT NULL) AS is_override
      FROM keys k
      LEFT JOIN log_agg l ON l.user_id = k.user_id AND l.work_date = k.work_date
      LEFT JOIN ov_rows o ON o.user_id = k.user_id AND o.work_date = k.work_date
    ),
    att_by_user AS (
      SELECT
        a.user_id,
        count(*) FILTER (WHERE NOT a.is_override AND a.day_credit >= 1.00)::int AS full_days_count,
        count(*) FILTER (WHERE NOT a.is_override AND a.day_credit > 0 AND a.day_credit < 1.00)::int AS half_days_count,
        count(*) FILTER (WHERE a.is_override)::int AS override_days_count,
        COALESCE(SUM(a.day_credit * a.multiplier), 0)::numeric(6,2) AS paid_days_total,
        COALESCE(SUM(a.worked_hours), 0)::numeric(6,2) AS total_worked_hours
      FROM daily_summary a
      GROUP BY a.user_id
    ),
    adj_by_user AS (
      SELECT
        pa.user_id,
        COALESCE(SUM(pa.amount) FILTER (WHERE pa.type IN ('bonus', 'overtime', 'commission', 'holiday_premium', 'reimbursement')), 0)::numeric(10,2) AS additions_total,
        COALESCE(SUM(pa.amount) FILTER (WHERE pa.type IN ('late_deduction', 'cash_advance', 'other_deduction')), 0)::numeric(10,2) AS deductions_total
      FROM public.payroll_adjustments pa
      WHERE pa.effective_date BETWEEN v_fin_start AND v_fin_end
        AND pa.is_active = true
      GROUP BY pa.user_id
    ),
    eligible_users AS (
      SELECT p.id, p.daily_rate
      FROM public.profiles p
      WHERE p.is_active = true
         OR p.id IN (SELECT user_id FROM att_by_user)
         OR p.id IN (SELECT user_id FROM adj_by_user)
    )
    SELECT
      v_fin_run_id,
      u.id,
      u.daily_rate,
      COALESCE(au.full_days_count, 0),
      COALESCE(au.half_days_count, 0),
      COALESCE(au.override_days_count, 0),
      COALESCE(au.paid_days_total, 0),
      COALESCE(au.total_worked_hours, 0),
      round(COALESCE(au.paid_days_total, 0) * u.daily_rate, 2),
      COALESCE(aj.additions_total, 0),
      COALESCE(aj.deductions_total, 0),
      round(COALESCE(au.paid_days_total, 0) * u.daily_rate, 2) + COALESCE(aj.additions_total, 0) - COALESCE(aj.deductions_total, 0)
    FROM eligible_users u
    LEFT JOIN att_by_user au ON au.user_id = u.id
    LEFT JOIN adj_by_user aj ON aj.user_id = u.id;

    v_payroll_runs_created := 1;
  END IF;

  RAISE NOTICE
    '[QA_SEED] monthly seed complete (% to %, finalized cutoff % to %, tz=%) — primary_orders: %, linked_addon_orders: %, voided_orders: %, shifts: %, time_logs: %, overrides: %, payroll_adjustments: %, payroll_runs: %, tasks: % (active profiles: %)',
    v_hist_start, v_today, v_fin_start, v_fin_end, v_tz,
    v_primary_orders_created, v_linked_addons_created, v_voided_orders_created,
    v_shifts_created, v_logs_created, v_overrides_created,
    v_adjustments_created, v_payroll_runs_created, v_tasks_created, v_user_count;
END
$$;

COMMIT;
