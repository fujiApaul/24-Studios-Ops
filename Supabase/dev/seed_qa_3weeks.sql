-- ============================================================================
-- 24 Studios Ops — 3-Week QA Seed Data (Idempotent, [QA_SEED] tagged)
-- File: supabase/dev/seed_qa_3weeks.sql
-- ============================================================================
-- HOW TO RUN:
--   1. Open Supabase Dashboard -> SQL Editor -> New Query.
--   2. Paste this entire script and click "Run".
--   3. Safe to re-run anytime: removes prior [QA_SEED] rows first inside the
--      same transaction so dates refresh cleanly around studio_today() (PHT).
--   4. To remove all dummy rows later, run: supabase/dev/cleanup_qa_3weeks.sql
--
-- SAFETY GUARANTEES:
--   - Wrapped in a single transaction (BEGIN; ... COMMIT;).
--   - NEVER modifies/inserts/deletes auth.users, public.profiles,
--     public.studio_settings, public.packages, public.addons, public.backdrops,
--     public.promotions, or public.task_templates.
--   - Reads active profiles/catalog dynamically; raises a clear exception if
--     no active profiles or no active packages exist.
--   - Leaves template_id NULL on all [QA_SEED] tasks so "Load Today's Routines"
--     remains cleanly testable without uniq_template_scheduled_date collisions.
--   - Uses ORD-YYYYMMDD-90xx (parent) and ORD-YYYYMMDD-91xx (linked add-on)
--     order numbers so it never collides with public.order_no_seq.
--
-- NOTE (migration 0008+):
--   - Deletes [QA_SEED] payroll_runs before payroll_adjustments, time_logs,
--     and attendance_overrides so trg_guard_finalized_* triggers never block
--     re-running this script.
--   - If you manually finalized a non-[QA_SEED] payroll run overlapping
--     [QA_SEED] dates, delete that manual test run first before re-seeding.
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

  -- Catalog lookups
  v_quick_snap public.packages%ROWTYPE;
  v_solo_duo_pkg public.packages%ROWTYPE;
  v_group_pkg public.packages%ROWTYPE;
  v_bday_pkg public.packages%ROWTYPE;
  v_promo_pkg_ids uuid[];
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

  -- Loop & order generation variables
  v_i int;
  v_offset int;
  v_u_idx int;
  v_uid uuid;
  v_work_date date;
  v_session_at timestamptz;
  v_order_id uuid;
  v_order_no text;
  v_cust_name text;
  v_booking_type text;
  v_pay_method text;
  v_pay_status text;
  v_total_pax int;
  v_eligible_heads int;
  v_id_verified boolean;
  v_subtotal numeric(10,2);
  v_discount numeric(10,2);
  v_total numeric(10,2);
  v_paid numeric(10,2);
  v_void_reason text;
  v_voided_by uuid;
  v_voided_at timestamptz;
  v_creator_id uuid;
  v_notes text;
  v_pkg public.packages%ROWTYPE;
  v_use_pkg boolean;
  v_add_edit boolean;
  v_add_pax_qty int;
  v_add_bd_qty int;
  v_add_print_qty int;
  v_use_stu10 boolean;
  v_is_split_pay boolean;
  v_bd_id uuid;
  v_bd_name text;
  v_bd_names text[];
  v_addon_lines text[];
  v_shoot_desc text;
  v_bd_limit int;

  -- Saved order arrays for Kanban shoot card linking
  v_shoot_order_ids uuid[] := '{}';
  v_shoot_order_nos text[] := '{}';
  v_shoot_customers text[] := '{}';
  v_shoot_descs text[] := '{}';
  v_shoot_has_edit boolean[] := '{}';
  v_shoot_count int := 0;
  v_so_idx int;

  -- Shift variables
  v_shift_date date;
  v_start_t time;
  v_end_t time;
  v_role_label text;

  -- Attendance variables
  v_in_ts timestamptz;
  v_out_ts timestamptz;
  v_break int;
  v_edited_by uuid;
  v_edited_at timestamptz;
  v_log_note text;
  v_admin_stamp text;

  -- Payment timestamp helpers (keep order_payments.work_date == Manila date of paid_at)
  v_pay_ts timestamptz;
  v_dep_ts timestamptz;
  v_bal_ts timestamptz;

  -- Linked mid-shoot add-on order capture & loop vars (0006/0007)
  v_link_parent_ids uuid[] := '{}';
  v_link_parent_customers text[] := '{}';
  v_link_parent_dates date[] := '{}';
  v_link_parent_sessions timestamptz[] := '{}';
  v_link_parent_count int := 0;
  v_child_idx int;
  v_child_order_id uuid;
  v_child_order_no text;
  v_child_subtotal numeric(10,2);
  v_child_work_date date;
  v_child_session_at timestamptz;
  v_child_pay_method text;
  v_child_addon public.addons%ROWTYPE;
  v_extra_bd_id uuid;
  v_extra_bd_name text;

  -- Historical finalized payroll run vars (0008)
  v_hist_start date;
  v_hist_end date;
  v_hist_run_id uuid;
  v_half_mins numeric;
  v_full_mins numeric;

  -- Summary counters
  v_orders_created int := 0;
  v_linked_addons_created int := 0;
  v_shifts_created int := 0;
  v_logs_created int := 0;
  v_overrides_created int := 0;
  v_adjustments_created int := 0;
  v_payroll_runs_created int := 0;
  v_tasks_created int := 0;

  -- Realistic customer names (Bulacan/Philippines studio feel)
  v_customers text[] := ARRAY[
    'Alyssa Mendoza', 'Joshua Reyes', 'Clarisse Santos', 'Miguel Bautista',
    'Bianca Villanueva', 'Paolo Cruz', 'Andrea Garcia', 'Daniel Torres',
    'Tricia Flores', 'Kevin Ramos', 'Samantha Lopez', 'Rafael Aquino',
    'Janine Gonzales', 'Mark Navarro', 'Coleen Castillo', 'Bryan Rivera',
    'Denise Morales', 'Patrick De Leon', 'Hannah Mercado', 'Jerome Pascual',
    'Patricia Soriano', 'Carl Salazar', 'Mikhaela Castro', 'Gabriel Manalang',
    'Erika Santiago', 'Enzo Valenzuela', 'Rina Evangelista', 'Nathaniel Perez',
    'Bea Alonzo-Cruz', 'Theo Francisco', 'Kaye Del Rosario', 'Marco Gutierrez'
  ];

  -- Realistic completed daily/ops task titles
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
  -- 0. Idempotent Pre-Cleanup (removes ONLY previous [QA_SEED] rows)
  --    Delete [QA_SEED] payroll_runs FIRST so 0008's trg_guard_finalized_*
  --    triggers never block re-running this script.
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

  -- Delete child linked add-on orders BEFORE parent orders (FK safety)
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
  -- 1. Dynamic Lookups & Safety Guards
  -- --------------------------------------------------------------------------
  SELECT array_agg(id ORDER BY role DESC, full_name ASC)
  INTO v_all_user_ids
  FROM public.profiles
  WHERE is_active = true;

  v_user_count := COALESCE(array_length(v_all_user_ids, 1), 0);
  IF v_user_count = 0 THEN
    RAISE EXCEPTION 'seed_qa_3weeks.sql requires at least one active profile in public.profiles';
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
  -- Always prefer non-admin staff for the unclosed prior-date shift so Admin's own Clock In stays clear
  v_open_log_user_id := COALESCE(v_staff_ids[1], v_all_user_ids[2], v_all_user_ids[1]);

  -- Packages
  IF NOT EXISTS (SELECT 1 FROM public.packages WHERE is_active = true) THEN
    RAISE EXCEPTION 'seed_qa_3weeks.sql requires at least one active package in public.packages';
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

  SELECT COALESCE(array_agg(id), '{}')
  INTO v_promo_pkg_ids
  FROM public.packages
  WHERE is_active = true AND allow_promotions = true;

  -- Add-ons (optional safe lookups)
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

  -- Backdrops (prefer available/low solid backdrops)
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

  -- Promotion lookup (STU10 / percent_per_head)
  SELECT * INTO v_stu10
  FROM public.promotions
  WHERE is_active = true AND (code = 'STU10' OR promo_type = 'percent_per_head')
  ORDER BY CASE WHEN code = 'STU10' THEN 0 ELSE 1 END
  LIMIT 1;
  v_has_stu10 := FOUND;

  v_today_start := (v_today::timestamp AT TIME ZONE v_tz);
  v_elapsed_today := GREATEST(v_now - v_today_start, interval '10 minutes');
  v_curr_mon := v_today - (extract(isodow FROM v_today)::int - 1);
  v_admin_stamp := to_char(v_now AT TIME ZONE v_tz, 'YYYY-MM-DD HH24:MI');

  -- --------------------------------------------------------------------------
  -- 2. POS Orders (32 orders across v_today - 18 to v_today + 5)
  -- --------------------------------------------------------------------------
  FOR v_i IN 1..32 LOOP
    v_cust_name := v_customers[v_i];
    v_creator_id := v_all_user_ids[((v_i - 1) % v_user_count) + 1];
    v_use_pkg := true;
    v_add_edit := false;
    v_add_pax_qty := 0;
    v_add_bd_qty := 0;
    v_add_print_qty := 0;
    v_use_stu10 := false;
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

    -- Distribute dates across today - 18d through today + 5d
    CASE v_i
      -- Historical paid/completed (1..16)
      WHEN 1  THEN v_work_date := v_today - 18; v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_pkg := v_quick_snap;
      WHEN 2  THEN v_work_date := v_today - 17; v_booking_type := 'walk_in'; v_pay_method := 'e_wallet'; v_pkg := v_solo_duo_pkg; v_use_stu10 := true;
      WHEN 3  THEN v_work_date := v_today - 16; v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pkg := v_group_pkg;    v_add_pax_qty := 1; v_is_split_pay := true;
      WHEN 4  THEN v_work_date := v_today - 15; v_booking_type := 'walk_in'; v_pay_method := 'bank';     v_pkg := v_solo_duo_pkg; v_add_edit := true;
      WHEN 5  THEN v_work_date := v_today - 14; v_booking_type := 'booking'; v_pay_method := 'cash';     v_pkg := v_bday_pkg;     v_add_bd_qty := 1;
      WHEN 6  THEN v_work_date := v_today - 13; v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_pkg := v_quick_snap;
      WHEN 7  THEN v_work_date := v_today - 12; v_booking_type := 'walk_in'; v_pay_method := 'e_wallet'; v_pkg := v_solo_duo_pkg; v_use_stu10 := true;
      WHEN 8  THEN v_work_date := v_today - 11; v_booking_type := 'booking'; v_pay_method := 'bank';     v_pkg := v_group_pkg;    v_add_pax_qty := 2; v_is_split_pay := true;
      WHEN 9  THEN v_work_date := v_today - 10; v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_use_pkg := false;      v_add_print_qty := 2;
      WHEN 10 THEN v_work_date := v_today - 9;  v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pkg := v_solo_duo_pkg; v_add_edit := true; v_is_split_pay := true;
      WHEN 11 THEN v_work_date := v_today - 8;  v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_pkg := v_quick_snap;
      WHEN 12 THEN v_work_date := v_today - 7;  v_booking_type := 'booking'; v_pay_method := 'bank';     v_pkg := v_group_pkg;    v_add_bd_qty := 1;
      WHEN 13 THEN v_work_date := v_today - 6;  v_booking_type := 'walk_in'; v_pay_method := 'e_wallet'; v_pkg := v_solo_duo_pkg; v_use_stu10 := true;
      WHEN 14 THEN v_work_date := v_today - 5;  v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_pay_status := 'voided'; v_pkg := v_solo_duo_pkg; v_void_reason := '[QA_SEED] Duplicate test order entered by mistake'; v_voided_by := v_admin_id;
      WHEN 15 THEN v_work_date := v_today - 4;  v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pkg := v_bday_pkg;     v_add_pax_qty := 1; v_is_split_pay := true;
      -- Cross-day split payment: ₱300 e_wallet deposit on v_today - 3, cash balance collected TODAY
      WHEN 16 THEN v_work_date := v_today - 3;  v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pkg := v_group_pkg;    v_is_split_pay := true;
      -- Voided booking (17)
      WHEN 17 THEN v_work_date := v_today - 2;  v_booking_type := 'booking'; v_pay_method := 'bank';     v_pay_status := 'voided'; v_pkg := v_group_pkg; v_void_reason := '[QA_SEED] Client cancelled session and requested void'; v_voided_by := v_admin_id;
      -- Yesterday / overdue SLA shoots (18..20)
      WHEN 18 THEN v_work_date := v_today - 1;  v_booking_type := 'walk_in'; v_pay_method := 'e_wallet'; v_pkg := v_solo_duo_pkg; v_add_edit := true;
      WHEN 19 THEN v_work_date := v_today - 1;  v_booking_type := 'booking'; v_pay_method := 'cash';     v_pkg := v_bday_pkg;     v_add_bd_qty := 1;
      WHEN 20 THEN v_work_date := v_today - 1;  v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_pkg := v_quick_snap;
      -- Today active & completed (21..26)
      WHEN 21 THEN v_work_date := v_today;      v_booking_type := 'walk_in'; v_pay_method := 'e_wallet'; v_pkg := v_solo_duo_pkg; v_use_stu10 := true;
      WHEN 22 THEN v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pay_status := 'deposit'; v_pkg := v_group_pkg;    v_add_pax_qty := 1;
      WHEN 23 THEN v_work_date := v_today;      v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_pkg := v_solo_duo_pkg; v_add_edit := true;
      WHEN 24 THEN v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'bank';     v_pay_status := 'deposit'; v_pkg := v_bday_pkg;
      WHEN 25 THEN v_work_date := v_today;      v_booking_type := 'walk_in'; v_pay_method := 'cash';     v_pkg := v_solo_duo_pkg; v_add_print_qty := 1;
      WHEN 26 THEN v_work_date := v_today;      v_booking_type := 'walk_in'; v_pay_method := 'e_wallet'; v_pkg := v_group_pkg;
      -- Upcoming bookings & open deposits (27..32)
      WHEN 27 THEN v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pay_status := 'deposit'; v_pkg := v_solo_duo_pkg;
      WHEN 28 THEN v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'bank';     v_pay_status := 'deposit'; v_pkg := v_group_pkg;    v_add_edit := true;
      WHEN 29 THEN v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pkg := v_bday_pkg;
      WHEN 30 THEN v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'bank';     v_pkg := v_solo_duo_pkg;
      WHEN 31 THEN v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'cash';     v_pkg := v_group_pkg;
      ELSE         v_work_date := v_today;      v_booking_type := 'booking'; v_pay_method := 'e_wallet'; v_pkg := v_solo_duo_pkg; v_add_print_qty := 2;
    END CASE;

    -- Session timestamps (future orders scheduled today+1..today+5)
    IF v_i IN (27, 29) THEN
      v_session_at := ((v_today + 1)::timestamp + time '14:00') AT TIME ZONE v_tz;
    ELSIF v_i IN (28, 30) THEN
      v_session_at := ((v_today + 2)::timestamp + time '15:00') AT TIME ZONE v_tz;
    ELSIF v_i = 31 THEN
      v_session_at := ((v_today + 4)::timestamp + time '11:00') AT TIME ZONE v_tz;
    ELSIF v_i = 32 THEN
      v_session_at := ((v_today + 5)::timestamp + time '16:30') AT TIME ZONE v_tz;
    ELSIF v_work_date = v_today THEN
      v_session_at := v_today_start + (v_elapsed_today * LEAST(0.95::float8, 0.25::float8 + (v_i - 20) * 0.10::float8));
    ELSE
      v_session_at := (v_work_date::timestamp + make_interval(hours => 10 + (v_i % 7), mins => (v_i % 2) * 30)) AT TIME ZONE v_tz;
    END IF;

    -- Pax calculation
    IF v_use_pkg THEN
      v_total_pax := GREATEST(v_pkg.min_pax, LEAST(v_pkg.max_pax, CASE WHEN v_pkg.category = 'group' THEN 4 ELSE 2 END)) + v_add_pax_qty;
      v_subtotal := v_pkg.price;
    ELSE
      v_total_pax := 1;
    END IF;

    -- Add-on subtotal contribution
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

    -- Safety fallback if add-on-only order had no matching extra_prints addon
    IF v_subtotal = 0 THEN
      v_use_pkg := true;
      v_pkg := v_quick_snap;
      v_subtotal := v_pkg.price;
    END IF;

    -- Apply STU10 only on eligible promo packages
    IF v_use_stu10 AND v_use_pkg AND v_pkg.allow_promotions AND v_has_stu10 THEN
      v_eligible_heads := CASE WHEN v_total_pax >= 2 AND (v_i % 2 = 0) THEN 1 ELSE GREATEST(1, v_total_pax - 1) END;
      v_eligible_heads := LEAST(v_eligible_heads, v_total_pax);
      v_id_verified := true;
      v_discount := round(v_pkg.price * (v_eligible_heads::numeric / v_total_pax::numeric) * (v_stu10.discount_value / 100.0), 2);
      v_discount := LEAST(v_discount, v_subtotal);
    ELSE
      v_use_stu10 := false;
      v_discount := 0;
    END IF;

    v_total := v_subtotal - v_discount;

    IF v_pay_status = 'paid' THEN
      v_paid := v_total;
    ELSIF v_pay_status = 'deposit' THEN
      v_paid := GREATEST(0, LEAST(300.00, v_total - 50.00));
    ELSE
      -- Voided orders keep initial recorded amount <= total
      v_paid := CASE WHEN v_booking_type = 'booking' THEN LEAST(300.00, v_total) ELSE v_total END;
      v_voided_at := v_session_at + interval '45 minutes';
    END IF;

    v_order_no := 'ORD-' || to_char(v_work_date, 'YYYYMMDD') || '-' || lpad((9000 + v_i)::text, 4, '0');
    v_notes := format('[QA_SEED] Sample %s order #%s', replace(v_booking_type, '_', '-'), v_i);

    INSERT INTO public.orders (
      order_no, created_by, customer_name, booking_type, session_at,
      total_pax, eligible_heads, id_verified, payment_method, payment_status,
      subtotal_amount, discount_amount, total_amount, amount_paid,
      voucher_notes, notes, void_reason, voided_by, voided_at,
      work_date, created_at
    )
    VALUES (
      v_order_no, v_creator_id, v_cust_name, v_booking_type, v_session_at,
      v_total_pax, v_eligible_heads, v_id_verified, v_pay_method, v_pay_status,
      v_subtotal, v_discount, v_total, v_paid,
      CASE WHEN v_i IN (3, 10) THEN 'Walk-in follow-up note [QA_SEED]' ELSE NULL END,
      v_notes,
      v_void_reason, v_voided_by, v_voided_at,
      v_work_date,
      LEAST(v_now, v_session_at - interval '10 minutes')
    )
    RETURNING id INTO v_order_id;

    v_orders_created := v_orders_created + 1;

    -- Order items
    IF v_use_pkg THEN
      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_order_id, 'package', v_pkg.id, v_pkg.name, v_pkg.price, 1, v_pkg.price
      );
    END IF;

    IF v_add_edit AND v_has_editing_addon THEN
      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_order_id, 'addon', v_editing_addon.id, v_editing_addon.name, v_editing_addon.price, 1, v_editing_addon.price
      );
    END IF;

    IF v_add_pax_qty > 0 AND v_has_extra_pax_addon THEN
      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_order_id, 'addon', v_extra_pax_addon.id, v_extra_pax_addon.name, v_extra_pax_addon.price, v_add_pax_qty, v_extra_pax_addon.price * v_add_pax_qty
      );
    END IF;

    IF v_add_bd_qty > 0 AND v_has_extra_bd_addon THEN
      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_order_id, 'addon', v_extra_bd_addon.id, v_extra_bd_addon.name, v_extra_bd_addon.price, v_add_bd_qty, v_extra_bd_addon.price * v_add_bd_qty
      );
    END IF;

    IF v_add_print_qty > 0 AND v_has_print_addon THEN
      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_order_id, 'addon', v_print_addon.id, v_print_addon.name, v_print_addon.price, v_add_print_qty, v_print_addon.price * v_add_print_qty
      );
    END IF;

    -- Order backdrops (1–3 distinct colors; overflow when extra backdrop add-on is present)
    IF v_use_pkg AND v_bd_count > 0 THEN
      v_bd_limit := CASE
        WHEN v_add_bd_qty > 0 THEN LEAST(v_bd_count, 2 + v_add_bd_qty)
        ELSE 1
      END;
      FOR v_offset IN 0..(v_bd_limit - 1) LOOP
        v_bd_id := v_backdrop_ids[((v_i + v_offset - 1) % v_bd_count) + 1];
        SELECT name INTO v_bd_name FROM public.backdrops WHERE id = v_bd_id;
        INSERT INTO public.order_backdrops (order_id, backdrop_id, backdrop_name_snapshot)
        VALUES (v_order_id, v_bd_id, v_bd_name)
        ON CONFLICT (order_id, backdrop_id) DO NOTHING;
        v_bd_names := array_append(v_bd_names, v_bd_name);
      END LOOP;
    END IF;

    -- Order promotions
    IF v_use_stu10 THEN
      INSERT INTO public.order_promotions (
        order_id, promotion_id, promo_name_snapshot, promo_type_snapshot, discount_applied, freebie_snapshot
      )
      VALUES (
        v_order_id, v_stu10.id, v_stu10.name, v_stu10.promo_type, v_discount, NULL
      );
    END IF;

    -- Order payments (work_date strictly matches Manila date of paid_at)
    IF v_paid > 0 THEN
      IF v_is_split_pay AND v_pay_status = 'paid' AND v_paid > 300.00 THEN
        IF v_i = 16 THEN
          -- Cross-day split: deposit paid on v_today - 3, balance paid TODAY
          v_dep_ts := LEAST(v_now, v_session_at);
          v_bal_ts := LEAST(v_now, v_today_start + (v_elapsed_today * 0.40::float8));
        ELSE
          v_dep_ts := LEAST(v_now, v_session_at - interval '1 day');
          v_bal_ts := LEAST(v_now, v_session_at);
        END IF;

        INSERT INTO public.order_payments (
          order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
        )
        VALUES (
          v_order_id, 300.00, 'e_wallet', 'initial', v_creator_id,
          (v_dep_ts AT TIME ZONE v_tz)::date, v_dep_ts,
          '[QA_SEED] Reservation deposit'
        );
        INSERT INTO public.order_payments (
          order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
        )
        VALUES (
          v_order_id, v_paid - 300.00, 'cash', 'balance', v_creator_id,
          (v_bal_ts AT TIME ZONE v_tz)::date, v_bal_ts,
          CASE WHEN v_i = 16
               THEN '[QA_SEED] Cross-day remaining balance collected today'
               ELSE '[QA_SEED] Session-day remaining balance'
          END
        );
      ELSE
        v_pay_ts := LEAST(v_now, v_session_at);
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

    -- Capture 3 non-voided parent orders (historical, yesterday, today) for linked add-on orders
    IF v_i IN (8, 18, 21) AND v_pay_status <> 'voided' THEN
      v_link_parent_ids := array_append(v_link_parent_ids, v_order_id);
      v_link_parent_customers := array_append(v_link_parent_customers, v_cust_name);
      v_link_parent_dates := array_append(v_link_parent_dates, v_work_date);
      v_link_parent_sessions := array_append(v_link_parent_sessions, v_session_at);
    END IF;

    -- Collect non-voided package orders for shoot card linking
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
    END IF;
  END LOOP;

  v_shoot_count := COALESCE(array_length(v_shoot_order_ids, 1), 0);

  -- --------------------------------------------------------------------------
  -- 2b. Linked Mid-Shoot Add-On Orders (parent_order_id IS NOT NULL)
  -- --------------------------------------------------------------------------
  v_link_parent_count := COALESCE(array_length(v_link_parent_ids, 1), 0);
  IF v_has_fallback_addon AND v_link_parent_count > 0 THEN
    FOR v_child_idx IN 1..v_link_parent_count LOOP
      v_child_work_date := v_link_parent_dates[v_child_idx];
      v_child_session_at := LEAST(v_now, v_link_parent_sessions[v_child_idx] + interval '15 minutes');
      v_child_order_no := 'ORD-' || to_char(v_child_work_date, 'YYYYMMDD') || '-' || lpad((9100 + v_child_idx)::text, 4, '0');
      v_child_pay_method := CASE v_child_idx WHEN 2 THEN 'e_wallet' ELSE 'cash' END;

      IF v_child_idx = 1 THEN
        -- Historical linked add-on (extra prints x2)
        IF v_has_print_addon THEN
          v_child_addon := v_print_addon;
        ELSE
          v_child_addon := v_fallback_addon;
        END IF;
        v_child_subtotal := v_child_addon.price * 2;
      ELSIF v_child_idx = 2 THEN
        -- Yesterday linked add-on (editing addon x1)
        IF v_has_editing_addon THEN
          v_child_addon := v_editing_addon;
        ELSE
          v_child_addon := v_fallback_addon;
        END IF;
        v_child_subtotal := v_child_addon.price;
      ELSE
        -- Today linked add-on (extra backdrop x1 + extra print x1 if available)
        IF v_has_extra_bd_addon THEN
          v_child_addon := v_extra_bd_addon;
        ELSE
          v_child_addon := v_fallback_addon;
        END IF;
        v_child_subtotal := v_child_addon.price;
        IF v_has_print_addon AND v_print_addon.id <> v_child_addon.id THEN
          v_child_subtotal := v_child_subtotal + v_print_addon.price;
        END IF;
      END IF;

      INSERT INTO public.orders (
        order_no, created_by, customer_name, booking_type, session_at,
        total_pax, eligible_heads, id_verified, payment_method, payment_status,
        subtotal_amount, discount_amount, total_amount, amount_paid,
        notes, work_date, created_at, parent_order_id
      )
      VALUES (
        v_child_order_no, v_primary_staff_id, v_link_parent_customers[v_child_idx],
        'walk_in', v_child_session_at,
        1, 0, false, v_child_pay_method, 'paid',
        v_child_subtotal, 0, v_child_subtotal, v_child_subtotal,
        format('[QA_SEED] Linked mid-shoot add-on order #%s', v_child_idx),
        v_child_work_date, v_child_session_at, v_link_parent_ids[v_child_idx]
      )
      RETURNING id INTO v_child_order_id;

      v_linked_addons_created := v_linked_addons_created + 1;

      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_child_order_id, 'addon', v_child_addon.id, v_child_addon.name, v_child_addon.price,
        CASE WHEN v_child_idx = 1 THEN 2 ELSE 1 END,
        v_child_addon.price * CASE WHEN v_child_idx = 1 THEN 2 ELSE 1 END
      );

      IF v_child_idx = 3 AND v_has_print_addon AND v_print_addon.id <> v_child_addon.id THEN
        INSERT INTO public.order_items (
          order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
        )
        VALUES (
          v_child_order_id, 'addon', v_print_addon.id, v_print_addon.name, v_print_addon.price, 1, v_print_addon.price
        );
      END IF;

      -- Attach 1 extra backdrop not already on the parent order (on child #3)
      IF v_child_idx = 3 AND v_bd_count > 0 THEN
        v_extra_bd_id := NULL;
        SELECT b.id, b.name
        INTO v_extra_bd_id, v_extra_bd_name
        FROM public.backdrops b
        WHERE b.id = ANY(v_backdrop_ids)
          AND NOT EXISTS (
            SELECT 1 FROM public.order_backdrops ob
            WHERE ob.order_id = v_link_parent_ids[v_child_idx]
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

      v_pay_ts := v_child_session_at;
      INSERT INTO public.order_payments (
        order_id, amount, payment_method, payment_kind, recorded_by, work_date, paid_at, notes
      )
      VALUES (
        v_child_order_id, v_child_subtotal, v_child_pay_method, 'initial', v_primary_staff_id,
        (v_pay_ts AT TIME ZONE v_tz)::date, v_pay_ts,
        format('[QA_SEED] Mid-shoot add-on payment #%s', v_child_idx)
      );
    END LOOP;
  END IF;

  -- --------------------------------------------------------------------------
  -- 3. Weekly Shifts (previous week, current week, next week)
  -- --------------------------------------------------------------------------
  FOR v_offset IN -7..13 LOOP
    v_shift_date := v_curr_mon + v_offset;

    FOR v_u_idx IN 1..v_user_count LOOP
      v_uid := v_all_user_ids[v_u_idx];

      -- Guarantee every active user has a shift TODAY, plus overlapping shifts on Mon/Wed/Fri of current week
      IF v_shift_date = v_today
         OR v_shift_date IN (v_curr_mon, v_curr_mon + 2, v_curr_mon + 4)
         OR ((v_offset + v_u_idx) % 3 <> 0) THEN

        CASE ((v_offset + v_u_idx + 14) % 3)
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
  -- 4. Attendance Time Logs & Overrides (v_today - 18 to v_today - 1)
  -- --------------------------------------------------------------------------
  FOR v_offset IN REVERSE 18..1 LOOP
    v_work_date := v_today - v_offset;

    FOR v_u_idx IN 1..v_user_count LOOP
      v_uid := v_all_user_ids[v_u_idx];

      -- Keep v_today - 16 strictly zero-punch for paid_leave override on v_primary_staff_id
      IF v_uid = v_primary_staff_id AND v_offset = 16 THEN
        CONTINUE;
      END IF;

      -- Keep v_today - 1 clear for the explicit unclosed prior-date shift
      IF v_uid = v_open_log_user_id AND v_offset = 1 THEN
        CONTINUE;
      END IF;

      v_edited_by := NULL;
      v_edited_at := NULL;
      v_break := 0;
      v_log_note := '[QA_SEED] Regular shift punch';

      -- Special scenarios on v_primary_staff_id
      IF v_uid = v_primary_staff_id AND v_offset = 17 THEN
        -- Below-threshold short punch (2.25h -> 0.00 credit)
        v_in_ts := (v_work_date::timestamp + time '09:00') AT TIME ZONE v_tz;
        v_out_ts := (v_work_date::timestamp + time '11:15') AT TIME ZONE v_tz;
        v_log_note := '[QA_SEED] Short errand punch (< 3.0h below threshold)';
        INSERT INTO public.time_logs (user_id, work_date, clock_in, clock_out, break_mins, source, admin_note)
        VALUES (v_uid, v_work_date, v_in_ts, v_out_ts, 0, 'mobile', v_log_note);
        v_logs_created := v_logs_created + 1;
        CONTINUE;

      ELSIF v_uid = v_primary_staff_id AND v_offset IN (14, 6) THEN
        -- Split-shift day (2 punches summing to 7.5h -> 1 day credit 1.00)
        INSERT INTO public.time_logs (user_id, work_date, clock_in, clock_out, break_mins, source, admin_note)
        VALUES (
          v_uid, v_work_date,
          (v_work_date::timestamp + time '09:00') AT TIME ZONE v_tz,
          (v_work_date::timestamp + time '12:30') AT TIME ZONE v_tz,
          0, 'web', '[QA_SEED] Split shift part 1'
        );
        INSERT INTO public.time_logs (user_id, work_date, clock_in, clock_out, break_mins, source, admin_note)
        VALUES (
          v_uid, v_work_date,
          (v_work_date::timestamp + time '14:00') AT TIME ZONE v_tz,
          (v_work_date::timestamp + time '18:00') AT TIME ZONE v_tz,
          0, 'mobile', '[QA_SEED] Split shift part 2'
        );
        v_logs_created := v_logs_created + 2;
        CONTINUE;

      ELSIF v_uid = v_primary_staff_id AND v_offset IN (12, 5) THEN
        -- Full day with 60-minute unpaid break
        v_in_ts := (v_work_date::timestamp + time '09:00') AT TIME ZONE v_tz;
        v_out_ts := (v_work_date::timestamp + time '18:00') AT TIME ZONE v_tz;
        v_break := 60;
        v_log_note := '[QA_SEED] Full shift with 60m break';

      ELSIF v_uid = v_primary_staff_id AND v_offset IN (11, 3) THEN
        -- Audited admin-edited log
        v_in_ts := (v_work_date::timestamp + time '09:30') AT TIME ZONE v_tz;
        v_out_ts := (v_work_date::timestamp + time '17:45') AT TIME ZONE v_tz;
        v_edited_by := v_admin_id;
        v_edited_at := v_now - interval '2 days';
        v_log_note := format(
          '[%s PHT · %s] [QA_SEED] Adjusted clock-out per studio CCTV log',
          v_admin_stamp,
          COALESCE(NULLIF(trim(v_admin_name), ''), 'Admin')
        );

      ELSIF (v_offset + v_u_idx) % 5 = 0 THEN
        -- Half day (4.0h -> 0.50 credit)
        v_in_ts := (v_work_date::timestamp + time '09:00') AT TIME ZONE v_tz;
        v_out_ts := (v_work_date::timestamp + time '13:00') AT TIME ZONE v_tz;
        v_log_note := '[QA_SEED] Half-day morning shift';

      ELSIF (v_offset + v_u_idx) % 7 = 0 THEN
        -- Rest day skip for natural roster variation
        CONTINUE;

      ELSE
        -- Standard full day (8.0h–8.5h -> 1.00 credit)
        v_in_ts := (v_work_date::timestamp + make_interval(hours => 9 + (v_u_idx % 2))) AT TIME ZONE v_tz;
        v_out_ts := (v_work_date::timestamp + make_interval(hours => 17 + (v_u_idx % 2), mins => 30)) AT TIME ZONE v_tz;
      END IF;

      INSERT INTO public.time_logs (
        user_id, work_date, clock_in, clock_out, break_mins, source,
        admin_note, edited_by, edited_at
      )
      VALUES (
        v_uid, v_work_date, v_in_ts, v_out_ts, v_break,
        CASE WHEN v_offset % 2 = 0 THEN 'web' ELSE 'mobile' END,
        v_log_note, v_edited_by, v_edited_at
      );
      v_logs_created := v_logs_created + 1;
    END LOOP;
  END LOOP;

  -- 1 unclosed prior-date shift (respects uniq_open_time_log)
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
      '[QA_SEED] Unclosed prior-date shift for banner QA'
    );
    v_logs_created := v_logs_created + 1;
  END IF;

  -- Attendance Overrides (5 distinct scenarios)
  INSERT INTO public.attendance_overrides (
    user_id, work_date, status, day_credit, multiplier, note, is_active, updated_by
  )
  VALUES (
    v_primary_staff_id, v_today - 16, 'paid_leave', 1.00, 1.00,
    '[QA_SEED] Approved paid leave (zero-punch day)', true, v_admin_id
  )
  ON CONFLICT (user_id, work_date) DO NOTHING;

  INSERT INTO public.attendance_overrides (
    user_id, work_date, status, day_credit, multiplier, note, is_active, updated_by
  )
  VALUES (
    v_primary_staff_id, v_today - 13, 'holiday', 1.00, 1.30,
    '[QA_SEED] Special non-working holiday duty (1.30x)', true, v_admin_id
  )
  ON CONFLICT (user_id, work_date) DO NOTHING;

  INSERT INTO public.attendance_overrides (
    user_id, work_date, status, day_credit, multiplier, note, is_active, updated_by
  )
  VALUES (
    v_admin_id, v_today - 10, 'holiday', 1.00, 2.00,
    '[QA_SEED] Regular holiday duty (2.00x)', true, v_admin_id
  )
  ON CONFLICT (user_id, work_date) DO NOTHING;

  INSERT INTO public.attendance_overrides (
    user_id, work_date, status, day_credit, multiplier, note, is_active, updated_by
  )
  VALUES (
    v_primary_staff_id, v_today - 7, 'half_day', 0.50, 1.00,
    '[QA_SEED] Approved half-day override', true, v_admin_id
  )
  ON CONFLICT (user_id, work_date) DO NOTHING;

  INSERT INTO public.attendance_overrides (
    user_id, work_date, status, day_credit, multiplier, note, is_active, updated_by
  )
  VALUES (
    v_primary_staff_id, v_today - 4, 'absent', 0.00, 1.00,
    '[QA_SEED] Soft-cleared override (is_active = false)', false, v_admin_id
  )
  ON CONFLICT (user_id, work_date) DO NOTHING;

  SELECT count(*)::int INTO v_overrides_created
  FROM public.attendance_overrides
  WHERE note LIKE '%[QA_SEED]%';

  -- --------------------------------------------------------------------------
  -- 4b. Payroll Adjustments (4 active + 1 soft-voided across v_today - 16..-3)
  --     Inserted BEFORE the historical finalized payroll run in Section 6.
  -- --------------------------------------------------------------------------
  INSERT INTO public.payroll_adjustments (
    user_id, effective_date, type, amount, reason, is_active, created_by
  )
  VALUES
    (v_primary_staff_id,   v_today - 16, 'bonus',         350.00, '[QA_SEED] Weekend peak shoot bonus', true, v_admin_id),
    (v_primary_staff_id,   v_today - 11, 'overtime',      250.00, '[QA_SEED] Extended evening group shoot overtime', true, v_admin_id),
    (v_secondary_staff_id, v_today - 8,  'reimbursement', 180.00, '[QA_SEED] Prop tape & backdrop clamp reimbursement', true, v_admin_id),
    (v_primary_staff_id,   v_today - 5,  'cash_advance',  500.00, '[QA_SEED] Mid-cutoff cash advance', true, v_admin_id);

  INSERT INTO public.payroll_adjustments (
    user_id, effective_date, type, amount, reason, is_active, created_by,
    voided_by, voided_at, void_reason
  )
  VALUES (
    v_primary_staff_id, v_today - 3, 'bonus', 200.00,
    '[QA_SEED] Duplicate bonus entry (soft-voided)',
    false, v_admin_id, v_admin_id, v_now - interval '1 day',
    '[QA_SEED] Entered twice'
  );

  v_adjustments_created := 5;

  -- --------------------------------------------------------------------------
  -- 5. Hybrid Kanban Tasks & Completed Log
  -- --------------------------------------------------------------------------
  -- 5a. Active Shoot Cards (9 cards covering overdue, amber <4h, fresh today, upcoming & unassigned)
  IF v_shoot_count > 0 THEN
    FOR v_i IN 1..LEAST(9, v_shoot_count) LOOP
      -- Pick from the tail of v_shoot_order_ids (recent/today/upcoming orders)
      v_so_idx := v_shoot_count - LEAST(9, v_shoot_count) + v_i;

      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        format('%s — %s', v_shoot_order_nos[v_so_idx], v_shoot_customers[v_so_idx]),
        v_shoot_descs[v_so_idx],
        'shoot',
        CASE v_i
          WHEN 1 THEN 'editing'
          WHEN 2 THEN 'ready_pickup'
          WHEN 3 THEN 'queued'
          WHEN 4 THEN 'shooting'
          WHEN 5 THEN 'editing'
          WHEN 6 THEN 'printing_qa'
          ELSE 'queued'
        END,
        CASE WHEN v_i IN (1, 5, 9) OR v_shoot_has_edit[v_so_idx] THEN 'urgent' ELSE 'normal' END,
        CASE v_i
          WHEN 1 THEN v_today - 1
          WHEN 2 THEN v_today - 1
          WHEN 3 THEN v_today
          WHEN 4 THEN v_today
          WHEN 5 THEN v_today
          WHEN 6 THEN v_today
          WHEN 7 THEN v_today + 1
          WHEN 8 THEN v_today + 2
          ELSE v_today + 4
        END,
        NULL,
        v_shoot_order_ids[v_so_idx],
        CASE v_i
          WHEN 1 THEN v_primary_staff_id
          WHEN 2 THEN v_primary_staff_id
          WHEN 3 THEN NULL                 -- Unassigned shoot (today)
          WHEN 4 THEN v_primary_staff_id
          WHEN 5 THEN v_admin_id           -- Locked for staff
          WHEN 6 THEN v_secondary_staff_id
          WHEN 7 THEN NULL                 -- Unassigned upcoming shoot
          WHEN 8 THEN v_primary_staff_id
          ELSE v_admin_id
        END,
        CASE v_i
          WHEN 1 THEN 'in_progress'
          WHEN 2 THEN 'ready_review'
          WHEN 3 THEN 'todo'
          WHEN 4 THEN 'in_progress'
          WHEN 5 THEN 'in_progress'
          WHEN 6 THEN 'in_progress'
          ELSE 'todo'
        END,
        v_i * 100,
        CASE v_i
          WHEN 1 THEN v_now - interval '3 hours'             -- Overdue 24h SLA
          WHEN 2 THEN v_now + interval '2 hours 20 minutes'  -- Amber <4h remaining SLA
          WHEN 3 THEN v_now + interval '21 hours'
          WHEN 4 THEN v_now + interval '19 hours'
          WHEN 5 THEN v_now + interval '17 hours'
          WHEN 6 THEN v_now + interval '15 hours'
          WHEN 7 THEN ((v_today + 2)::timestamp + time '14:00') AT TIME ZONE v_tz
          WHEN 8 THEN ((v_today + 3)::timestamp + time '15:00') AT TIME ZONE v_tz
          ELSE ((v_today + 5)::timestamp + time '11:00') AT TIME ZONE v_tz
        END,
        NULL, NULL, false, v_admin_id
      );
      v_tasks_created := v_tasks_created + 1;
    END LOOP;
  END IF;

  -- 5b. Active Daily & Ops Cards (9 cards: 2 overdue, 5 today, 2 upcoming, 3 unassigned)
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
    ('Audit 24h Google Drive soft-copy folders', 'Confirm all yesterday shoots have shared links sent. [QA_SEED]', 'daily', NULL, 'urgent',
      v_today, NULL, NULL, NULL, 'todo', 700, NULL, false, v_admin_id),
    ('Prep seasonal backdrop rack inspection', 'Check brackets and steam wrinkles on velvet backdrop. [QA_SEED]', 'ops', NULL, 'normal',
      v_today + 2, NULL, NULL, v_primary_staff_id, 'todo', 800, NULL, false, v_admin_id),
    ('Order extra polaroid film packs', 'Check inventory count before next week promo push. [QA_SEED]', 'ops', NULL, 'low',
      v_today + 4, NULL, NULL, v_secondary_staff_id, 'todo', 900, NULL, false, v_admin_id);
  v_tasks_created := v_tasks_created + 9;

  -- 5c. Completed Tasks — 5 completed TODAY (so Daily Progress Strip is immediately populated)
  FOR v_i IN 1..5 LOOP
    v_uid := v_all_user_ids[((v_i - 1) % v_user_count) + 1];
    IF v_i <= 3 THEN
      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        v_done_daily_titles[v_i],
        CASE WHEN v_i = 2
             THEN 'Completed unassigned routine task today. [QA_SEED]'
             ELSE format('Completed routine task #%s today. [QA_SEED]', v_i)
        END,
        'daily', NULL, 'normal',
        v_today, NULL, NULL,
        CASE WHEN v_i = 2 THEN NULL ELSE v_uid END,
        'done',
        v_i * 50, NULL,
        v_today_start + (v_elapsed_today * (v_i::float8 / 6.0::float8)),
        CASE WHEN v_i = 2 THEN v_primary_staff_id ELSE v_uid END,
        false, v_admin_id
      );
    ELSE
      v_so_idx := LEAST(v_shoot_count, v_i - 2);
      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        CASE WHEN v_shoot_count > 0
             THEN format('%s — %s', v_shoot_order_nos[v_so_idx], v_shoot_customers[v_so_idx])
             ELSE format('Delivered shoot session #%s', v_i) END,
        CASE WHEN v_shoot_count > 0
             THEN v_shoot_descs[v_so_idx]
             ELSE 'Delivered soft copies via Google Drive. [QA_SEED]' END,
        'shoot', 'ready_pickup', 'normal',
        v_today, NULL,
        CASE WHEN v_shoot_count > 0 THEN v_shoot_order_ids[v_so_idx] ELSE NULL END,
        v_uid, 'done',
        v_i * 50,
        v_today_start + interval '20 hours',
        v_today_start + (v_elapsed_today * (v_i::float8 / 6.0::float8)),
        v_uid, false, v_admin_id
      );
    END IF;
    v_tasks_created := v_tasks_created + 1;
  END LOOP;

  -- 5d. Completed Tasks — 31 historical done tasks (today - 18 to today - 1) -> 36 total (> 25/page)
  FOR v_i IN 1..31 LOOP
    v_offset := ((v_i - 1) % 18) + 1;
    v_work_date := v_today - v_offset;
    v_uid := v_all_user_ids[((v_i - 1) % v_user_count) + 1];

    IF v_i % 3 = 0 AND v_shoot_count > 0 THEN
      v_so_idx := LEAST(v_shoot_count, 3 + (v_i / 3));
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
        v_work_date, NULL, v_shoot_order_ids[v_so_idx],
        CASE WHEN v_i = 3 THEN NULL ELSE v_uid END,
        'done',
        1000 + v_i,
        -- SLA due 24h after shoot date 14:00 PHT; 3 shoots marked SLA Late
        ((v_work_date + 1)::timestamp + time '14:00') AT TIME ZONE v_tz,
        CASE
          WHEN v_i IN (6, 15, 24) THEN ((v_work_date + 1)::timestamp + time '16:30') AT TIME ZONE v_tz
          ELSE ((v_work_date)::timestamp + time '19:30') AT TIME ZONE v_tz
        END,
        CASE WHEN v_i = 3 THEN v_primary_staff_id ELSE v_uid END,
        false, v_admin_id
      );
    ELSE
      INSERT INTO public.tasks (
        title, description, task_type, shoot_stage, priority,
        scheduled_date, template_id, order_id, assignee_id, status,
        position, due_at, completed_at, completed_by, is_archived, created_by
      )
      VALUES (
        v_done_daily_titles[((v_i - 1) % array_length(v_done_daily_titles, 1)) + 1],
        format('Historical completed checklist item #%s. [QA_SEED]', v_i),
        CASE WHEN v_i % 2 = 0 THEN 'daily' ELSE 'ops' END,
        NULL,
        CASE WHEN v_i % 5 = 0 THEN 'urgent' ELSE 'normal' END,
        v_work_date, NULL, NULL, v_uid, 'done',
        1000 + v_i,
        NULL,
        (v_work_date::timestamp + make_interval(hours => 11 + (v_i % 8), mins => (v_i * 7) % 50)) AT TIME ZONE v_tz,
        v_uid, false, v_admin_id
      );
    END IF;
    v_tasks_created := v_tasks_created + 1;
  END LOOP;

  -- 5e. 2 Archived tasks (must stay hidden from both Active Board and Completed Log)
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
      9100, (((v_today - 8)::timestamp AT TIME ZONE v_tz) + interval '18 hours'), v_primary_staff_id,
      true, v_now - interval '2 days', v_admin_id, v_admin_id);
  v_tasks_created := v_tasks_created + 2;

  -- --------------------------------------------------------------------------
  -- 6. Historical Finalized Payroll Run (v_today - 18 .. v_today - 14)
  --    Inserted LAST so all logs/overrides/adjustments exist before the
  --    trg_guard_finalized_* triggers lock that period. Computes snapshots
  --    directly without calling finalize_payroll_run() because auth.uid() is
  --    NULL in the Supabase SQL Editor.
  -- --------------------------------------------------------------------------
  v_hist_start := v_today - 18;
  v_hist_end := v_today - 14;

  IF NOT EXISTS (
    SELECT 1
    FROM public.payroll_runs r
    WHERE daterange(r.period_start, r.period_end, '[]') && daterange(v_hist_start, v_hist_end, '[]')
  ) THEN
    SELECT half_day_min_hours * 60.0, full_day_min_hours * 60.0
    INTO v_half_mins, v_full_mins
    FROM public.studio_settings
    WHERE id = 1;

    v_half_mins := COALESCE(v_half_mins, 180.0);
    v_full_mins := COALESCE(v_full_mins, 360.0);

    INSERT INTO public.payroll_runs (
      period_start, period_end, status, notes, finalized_by, finalized_at
    )
    VALUES (
      v_hist_start,
      v_hist_end,
      'finalized',
      '[QA_SEED] Sample finalized historical cutoff',
      v_admin_id,
      v_now - interval '10 days'
    )
    RETURNING id INTO v_hist_run_id;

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
      WHERE tl.work_date BETWEEN v_hist_start AND v_hist_end
      GROUP BY tl.user_id, tl.work_date
    ),
    ov_rows AS (
      SELECT ao.*
      FROM public.attendance_overrides ao
      WHERE ao.work_date BETWEEN v_hist_start AND v_hist_end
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
      WHERE pa.effective_date BETWEEN v_hist_start AND v_hist_end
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
      v_hist_run_id,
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
    '[QA_SEED] seed complete for studio_today = % (%) — orders: %, linked_addon_orders: %, shifts: %, time_logs: %, overrides: %, payroll_adjustments: %, payroll_runs: %, tasks: % (active profiles: %)',
    v_today, v_tz, v_orders_created, v_linked_addons_created, v_shifts_created, v_logs_created, v_overrides_created, v_adjustments_created, v_payroll_runs_created, v_tasks_created, v_user_count;
END
$$;

COMMIT;
