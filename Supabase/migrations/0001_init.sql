-- ============================================================================
-- 24 Studios Ops — Initial Schema, RLS Policies, Triggers & RPCs
-- Migration: 0001_init.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Sequence for human-readable order numbers (ORD-YYYYMMDD-0001)
CREATE SEQUENCE IF NOT EXISTS public.order_no_seq START 1;

-- ============================================================================
-- 1. TABLES (19 Total)
-- ============================================================================

CREATE TABLE public.studio_settings (
  id int PRIMARY KEY CHECK (id = 1),
  studio_name text NOT NULL DEFAULT '24 Studios',
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  currency_code text NOT NULL DEFAULT 'PHP',
  default_reservation_fee numeric(10,2) NOT NULL DEFAULT 300.00 CHECK (default_reservation_fee >= 0),
  digital_delivery_sla_hours int NOT NULL DEFAULT 24 CHECK (digital_delivery_sla_hours > 0),
  half_day_min_hours numeric(4,2) NOT NULL DEFAULT 3.00 CHECK (half_day_min_hours >= 0),
  full_day_min_hours numeric(4,2) NOT NULL DEFAULT 6.00,
  auto_create_kanban_on_order boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (full_day_min_hours >= half_day_min_hours)
);

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  daily_rate numeric(10,2) NOT NULL DEFAULT 0 CHECK (daily_rate >= 0),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('solo_duo', 'group', 'birthday', 'seasonal')),
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  duration_mins int NOT NULL CHECK (duration_mins > 0),
  min_pax int NOT NULL DEFAULT 1 CHECK (min_pax > 0),
  max_pax int NOT NULL DEFAULT 2,
  included_pets int NOT NULL DEFAULT 1 CHECK (included_pets >= 0),
  included_backdrops_limit int CHECK (included_backdrops_limit IS NULL OR included_backdrops_limit > 0),
  allowed_backdrop_ids uuid[],
  included_strips int NOT NULL DEFAULT 0 CHECK (included_strips >= 0),
  included_polaroids int NOT NULL DEFAULT 0 CHECK (included_polaroids >= 0),
  included_postcards int NOT NULL DEFAULT 0 CHECK (included_postcards >= 0),
  perks_summary text,
  badge_label text,
  available_from date,
  available_until date,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  CHECK (max_pax >= min_pax),
  CHECK (available_from IS NULL OR available_until IS NULL OR available_until >= available_from)
);

CREATE TABLE public.addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('photo_session', 'pax', 'extra_prints', 'others')),
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  requires_editing boolean NOT NULL DEFAULT false,
  available_from date,
  available_until date,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  CHECK (available_from IS NULL OR available_until IS NULL OR available_until >= available_from)
);

CREATE TABLE public.backdrops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  backdrop_type text NOT NULL DEFAULT 'solid' CHECK (backdrop_type IN ('solid', 'themed')),
  hex_color text NOT NULL CHECK (hex_color ~ '^#[0-9A-Fa-f]{6}$'),
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'low', 'out')),
  available_from date,
  available_until date,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  CHECK (available_from IS NULL OR available_until IS NULL OR available_until >= available_from)
);

CREATE TABLE public.promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text,
  promo_type text NOT NULL CHECK (promo_type IN ('percent_per_head', 'percent_order', 'fixed_amount', 'freebie_voucher')),
  discount_value numeric(10,2) NOT NULL DEFAULT 0,
  freebie_label text,
  applies_to_categories text[],
  applies_to_package_ids uuid[],
  requires_id boolean NOT NULL DEFAULT false,
  requires_paid_booking boolean NOT NULL DEFAULT false,
  max_redemptions int CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  starts_at date,
  ends_at date,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at >= starts_at),
  CHECK (
    (promo_type IN ('percent_per_head', 'percent_order') AND discount_value > 0 AND discount_value <= 100)
    OR (promo_type = 'fixed_amount' AND discount_value > 0)
    OR (promo_type = 'freebie_voucher' AND discount_value = 0 AND freebie_label IS NOT NULL AND length(trim(freebie_label)) > 0)
  )
);

CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  customer_name text NOT NULL,
  booking_type text NOT NULL DEFAULT 'walk_in' CHECK (booking_type IN ('walk_in', 'booking')),
  session_at timestamptz NOT NULL DEFAULT now(),
  total_pax int NOT NULL DEFAULT 1 CHECK (total_pax > 0),
  eligible_heads int NOT NULL DEFAULT 0,
  id_verified boolean NOT NULL DEFAULT false,
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'e_wallet', 'bank', 'card')),
  payment_status text NOT NULL CHECK (payment_status IN ('deposit', 'paid', 'voided')),
  subtotal_amount numeric(10,2) NOT NULL CHECK (subtotal_amount >= 0),
  discount_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount numeric(10,2) NOT NULL CHECK (total_amount >= 0),
  amount_paid numeric(10,2) NOT NULL CHECK (amount_paid >= 0),
  voucher_notes text,
  notes text,
  void_reason text,
  voided_by uuid REFERENCES public.profiles(id),
  voided_at timestamptz,
  work_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (eligible_heads >= 0 AND eligible_heads <= total_pax),
  CHECK (discount_amount <= subtotal_amount),
  CHECK (total_amount = subtotal_amount - discount_amount),
  CHECK (amount_paid <= total_amount),
  CHECK (payment_status <> 'voided' OR (void_reason IS NOT NULL AND length(trim(void_reason)) > 0))
);

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('package', 'addon')),
  item_id uuid NOT NULL,
  item_name_snapshot text NOT NULL,
  unit_price_snapshot numeric(10,2) NOT NULL CHECK (unit_price_snapshot >= 0),
  quantity int NOT NULL CHECK (quantity > 0),
  line_total numeric(10,2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE public.order_backdrops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  backdrop_id uuid NOT NULL REFERENCES public.backdrops(id),
  backdrop_name_snapshot text NOT NULL,
  UNIQUE (order_id, backdrop_id)
);

CREATE TABLE public.order_promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  promotion_id uuid NOT NULL REFERENCES public.promotions(id),
  promo_name_snapshot text NOT NULL,
  promo_type_snapshot text NOT NULL,
  discount_applied numeric(10,2) NOT NULL DEFAULT 0 CHECK (discount_applied >= 0),
  freebie_snapshot text,
  UNIQUE (order_id, promotion_id)
);

CREATE TABLE public.order_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'e_wallet', 'bank', 'card')),
  payment_kind text NOT NULL CHECK (payment_kind IN ('initial', 'balance')),
  recorded_by uuid NOT NULL REFERENCES public.profiles(id),
  work_date date NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  notes text
);

CREATE TABLE public.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  shift_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  role_label text NOT NULL DEFAULT 'Studio Staff',
  notes text,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);

CREATE TABLE public.time_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  work_date date NOT NULL,
  clock_in timestamptz NOT NULL DEFAULT now(),
  clock_out timestamptz,
  break_mins int NOT NULL DEFAULT 0 CHECK (break_mins >= 0),
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'mobile')),
  admin_note text,
  edited_by uuid REFERENCES public.profiles(id),
  edited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (clock_out IS NULL OR clock_out > clock_in)
);

CREATE TABLE public.attendance_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  work_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'half_day', 'absent', 'paid_leave', 'unpaid_leave', 'rest_day', 'holiday')),
  day_credit numeric(3,2) NOT NULL CHECK (day_credit >= 0),
  multiplier numeric(4,2) NOT NULL DEFAULT 1.00 CHECK (multiplier >= 0),
  note text,
  updated_by uuid NOT NULL REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, work_date)
);

CREATE TABLE public.payroll_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  effective_date date NOT NULL,
  type text NOT NULL CHECK (type IN ('bonus', 'overtime', 'commission', 'holiday_premium', 'late_deduction', 'cash_advance', 'other_deduction')),
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_start date NOT NULL,
  period_end date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
  notes text,
  finalized_by uuid REFERENCES public.profiles(id),
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start),
  UNIQUE (period_start, period_end),
  CONSTRAINT payroll_runs_no_overlap
    EXCLUDE USING gist (daterange(period_start, period_end, '[]') WITH &&)
);

CREATE TABLE public.payroll_run_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  daily_rate_snapshot numeric(10,2) NOT NULL CHECK (daily_rate_snapshot >= 0),
  full_days_count int NOT NULL DEFAULT 0,
  half_days_count int NOT NULL DEFAULT 0,
  override_days_count int NOT NULL DEFAULT 0,
  paid_days_total numeric(6,2) NOT NULL DEFAULT 0,
  total_worked_hours numeric(6,2) NOT NULL DEFAULT 0,
  base_pay numeric(10,2) NOT NULL DEFAULT 0,
  additions_total numeric(10,2) NOT NULL DEFAULT 0,
  deductions_total numeric(10,2) NOT NULL DEFAULT 0,
  net_estimated_pay numeric(10,2) NOT NULL DEFAULT 0,
  UNIQUE (run_id, user_id)
);

CREATE TABLE public.task_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  task_type text NOT NULL DEFAULT 'daily' CHECK (task_type IN ('daily', 'ops')),
  default_assignee_id uuid REFERENCES public.profiles(id),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'urgent')),
  days_of_week int[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}',
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. CORE HELPER FUNCTIONS (Needed before tasks default & RLS policies)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.studio_tz()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT timezone FROM public.studio_settings WHERE id = 1), 'Asia/Manila');
$$;

CREATE OR REPLACE FUNCTION public.studio_today()
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (now() AT TIME ZONE public.studio_tz())::date;
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND is_active = true
  );
$$;

CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  task_type text NOT NULL DEFAULT 'daily' CHECK (task_type IN ('daily', 'ops', 'shoot')),
  shoot_stage text CHECK (shoot_stage IS NULL OR shoot_stage IN ('queued', 'shooting', 'editing', 'printing_qa', 'ready_pickup')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'urgent')),
  scheduled_date date NOT NULL DEFAULT public.studio_today(),
  template_id uuid REFERENCES public.task_templates(id),
  order_id uuid REFERENCES public.orders(id),
  assignee_id uuid REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'ready_review', 'done')),
  position int NOT NULL DEFAULT 1000,
  due_at timestamptz,
  completed_at timestamptz,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (task_type = 'shoot' OR shoot_stage IS NULL)
);

CREATE OR REPLACE FUNCTION public.can_read_order(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_admin()
  OR (
    public.is_active_user()
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = p_order_id
        AND (
          o.work_date = public.studio_today()
          OR o.payment_status = 'deposit'
          OR o.created_by = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.tasks t
            WHERE t.order_id = o.id
              AND t.is_archived = false
              AND t.status <> 'done'
          )
        )
    )
  );
$$;

-- ============================================================================
-- 3. INDEXES
-- ============================================================================

CREATE UNIQUE INDEX uniq_open_time_log
  ON public.time_logs (user_id)
  WHERE clock_out IS NULL;

CREATE UNIQUE INDEX uniq_template_scheduled_date
  ON public.tasks (template_id, scheduled_date)
  WHERE template_id IS NOT NULL AND is_archived = false;

CREATE INDEX idx_orders_work_date ON public.orders (work_date);
CREATE INDEX idx_orders_payment_status ON public.orders (payment_status);
CREATE INDEX idx_order_items_order_id ON public.order_items (order_id);
CREATE INDEX idx_order_backdrops_order_id ON public.order_backdrops (order_id);
CREATE INDEX idx_order_promotions_promo_id ON public.order_promotions (promotion_id);
CREATE INDEX idx_order_payments_work_date ON public.order_payments (work_date);
CREATE INDEX idx_order_payments_order_id ON public.order_payments (order_id);
CREATE INDEX idx_time_logs_user_work_date ON public.time_logs (user_id, work_date);
CREATE INDEX idx_shifts_date ON public.shifts (shift_date, user_id);
CREATE INDEX idx_payroll_adj_effective_date ON public.payroll_adjustments (effective_date, user_id);
CREATE INDEX idx_tasks_active_board ON public.tasks (status, scheduled_date, assignee_id) WHERE is_archived = false;
CREATE INDEX idx_tasks_completed ON public.tasks (completed_at DESC) WHERE status = 'done' AND is_archived = false;
CREATE INDEX idx_tasks_order_id ON public.tasks (order_id) WHERE order_id IS NOT NULL;

-- ============================================================================
-- 4. TRIGGERS (Auth Onboarding & updated_at)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_studio_settings_updated_at
  BEFORE UPDATE ON public.studio_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_attendance_overrides_updated_at
  BEFORE UPDATE ON public.attendance_overrides
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, role, daily_rate, is_active)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1)),
    NEW.email,
    'staff',
    0,
    false
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ============================================================================
-- 5. ROW LEVEL SECURITY (ALL 19 TABLES)
-- ============================================================================

ALTER TABLE public.studio_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backdrops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_backdrops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_run_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

-- studio_settings
CREATE POLICY studio_settings_select ON public.studio_settings
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY studio_settings_admin_update ON public.studio_settings
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- profiles (self can read own row even before activation so PendingActivationPage works)
CREATE POLICY profiles_self_select ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_admin());
CREATE POLICY profiles_admin_insert ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY profiles_admin_update ON public.profiles
  FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- packages, addons, backdrops, promotions
CREATE POLICY packages_select ON public.packages
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY packages_admin_write ON public.packages
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY addons_select ON public.addons
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY addons_admin_write ON public.addons
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY backdrops_select ON public.backdrops
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY backdrops_admin_write ON public.backdrops
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY promotions_select ON public.promotions
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY promotions_admin_write ON public.promotions
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- orders & children (read via can_read_order; writes via RPCs only)
CREATE POLICY orders_select ON public.orders
  FOR SELECT TO authenticated USING (public.can_read_order(id));

CREATE POLICY order_items_select ON public.order_items
  FOR SELECT TO authenticated USING (public.can_read_order(order_id));

CREATE POLICY order_backdrops_select ON public.order_backdrops
  FOR SELECT TO authenticated USING (public.can_read_order(order_id));

CREATE POLICY order_promotions_select ON public.order_promotions
  FOR SELECT TO authenticated USING (public.can_read_order(order_id));

CREATE POLICY order_payments_select ON public.order_payments
  FOR SELECT TO authenticated USING (public.can_read_order(order_id));

-- shifts
CREATE POLICY shifts_select ON public.shifts
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_user() AND user_id = auth.uid()));
CREATE POLICY shifts_admin_write ON public.shifts
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- time_logs (staff mutate via clock_in / clock_out RPCs; admin may edit directly)
CREATE POLICY time_logs_select ON public.time_logs
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_user() AND user_id = auth.uid()));
CREATE POLICY time_logs_admin_write ON public.time_logs
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- attendance_overrides
CREATE POLICY attendance_overrides_select ON public.attendance_overrides
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_user() AND user_id = auth.uid()));
CREATE POLICY attendance_overrides_admin_write ON public.attendance_overrides
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- payroll_adjustments
CREATE POLICY payroll_adjustments_select ON public.payroll_adjustments
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_user() AND user_id = auth.uid()));
CREATE POLICY payroll_adjustments_admin_write ON public.payroll_adjustments
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- payroll_runs & payroll_run_items (writes via finalize_payroll_run RPC)
CREATE POLICY payroll_runs_select ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_user() AND status = 'finalized'));

CREATE POLICY payroll_run_items_select ON public.payroll_run_items
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_user()
      AND user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.payroll_runs r
        WHERE r.id = run_id AND r.status = 'finalized'
      )
    )
  );

-- task_templates
CREATE POLICY task_templates_select ON public.task_templates
  FOR SELECT TO authenticated USING (public.is_active_user());
CREATE POLICY task_templates_admin_write ON public.task_templates
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- tasks (staff mutate via move_task_status / claim_unassigned_task / spawn_daily_tasks RPCs)
CREATE POLICY tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_user()
      AND is_archived = false
      -- Order-linked cards follow the same visibility rule as the order itself
      AND (order_id IS NULL OR public.can_read_order(order_id))
    )
  );
CREATE POLICY tasks_admin_write ON public.tasks
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ============================================================================
-- 6. RPC FUNCTIONS (14 Total)
-- ============================================================================

-- 6.1 Safe Staff Directory (names & roles without daily_rate/email)
CREATE OR REPLACE FUNCTION public.get_staff_directory()
RETURNS TABLE (
  id uuid,
  full_name text,
  role text,
  is_active boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name, p.role, p.is_active
  FROM public.profiles p
  WHERE p.is_active = true
  ORDER BY p.full_name ASC;
END;
$$;

-- 6.2 Active Promotions with Server-Counted Remaining Slots
CREATE OR REPLACE FUNCTION public.get_active_promotions()
RETURNS TABLE (
  id uuid,
  name text,
  code text,
  promo_type text,
  discount_value numeric,
  freebie_label text,
  applies_to_categories text[],
  applies_to_package_ids uuid[],
  requires_id boolean,
  requires_paid_booking boolean,
  max_redemptions int,
  starts_at date,
  ends_at date,
  redemptions_used int,
  redemptions_remaining int
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := public.studio_today();
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  RETURN QUERY
  SELECT
    pr.id,
    pr.name,
    pr.code,
    pr.promo_type,
    pr.discount_value,
    pr.freebie_label,
    pr.applies_to_categories,
    pr.applies_to_package_ids,
    pr.requires_id,
    pr.requires_paid_booking,
    pr.max_redemptions,
    pr.starts_at,
    pr.ends_at,
    COALESCE(cnt.used_count, 0)::int AS redemptions_used,
    CASE
      WHEN pr.max_redemptions IS NULL THEN NULL
      ELSE GREATEST(0, pr.max_redemptions - COALESCE(cnt.used_count, 0))::int
    END AS redemptions_remaining
  FROM public.promotions pr
  LEFT JOIN (
    SELECT op.promotion_id, count(*)::int AS used_count
    FROM public.order_promotions op
    JOIN public.orders o ON o.id = op.order_id
    WHERE o.payment_status <> 'voided'
    GROUP BY op.promotion_id
  ) cnt ON cnt.promotion_id = pr.id
  WHERE pr.is_active = true
    AND (pr.starts_at IS NULL OR pr.starts_at <= v_today)
    AND (pr.ends_at IS NULL OR pr.ends_at >= v_today)
  ORDER BY pr.promo_type, pr.name;
END;
$$;

-- 6.3 Create POS Order (Authoritative Pricing, Promos, Multi-Backdrop & Kanban Link)
CREATE OR REPLACE FUNCTION public.create_pos_order(
  p_package_id uuid DEFAULT NULL,
  p_addons jsonb DEFAULT '[]'::jsonb,
  p_backdrop_ids uuid[] DEFAULT '{}'::uuid[],
  p_customer_name text DEFAULT '',
  p_booking_type text DEFAULT 'walk_in',
  p_session_at timestamptz DEFAULT NULL,
  p_total_pax int DEFAULT 1,
  p_payment_method text DEFAULT 'cash',
  p_payment_status text DEFAULT 'paid',
  p_amount_paid numeric DEFAULT 0,
  p_promotion_ids uuid[] DEFAULT '{}'::uuid[],
  p_eligible_heads int DEFAULT 0,
  p_id_verified boolean DEFAULT false,
  p_voucher_notes text DEFAULT NULL,
  p_manual_discount_amount numeric DEFAULT 0,
  p_notes text DEFAULT NULL,
  p_create_task boolean DEFAULT true,
  p_task_assignee_id uuid DEFAULT NULL,
  p_due_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := public.studio_today();
  v_tz text := public.studio_tz();
  v_sla_hours int;
  v_session_at timestamptz := COALESCE(p_session_at, now());
  v_pkg public.packages%ROWTYPE;
  v_addon_rec record;
  v_addon_elem jsonb;
  v_addon_id uuid;
  v_addon_qty int;
  v_has_extra_backdrop_addon boolean := false;
  v_extra_backdrop_qty int := 0;
  v_has_editing_addon boolean := false;
  v_subtotal numeric(10,2) := 0;
  v_pkg_price numeric(10,2) := 0;
  v_item_count int := 0;
  v_promo record;
  v_monetary_promo_count int := 0;
  v_promo_discount numeric(10,2) := 0;
  v_this_discount numeric(10,2) := 0;
  v_manual_discount numeric(10,2) := COALESCE(p_manual_discount_amount, 0);
  v_total_discount numeric(10,2) := 0;
  v_total_amount numeric(10,2) := 0;
  v_effective_paid numeric(10,2) := 0;
  v_used_count int;
  v_order_id uuid;
  v_order_no text;
  v_task_id uuid := NULL;
  v_backdrop_rec record;
  v_backdrop_names text[] := '{}';
  v_addon_lines text[] := '{}';
  v_freebie_lines text[] := '{}';
  v_task_desc text;
  v_unique_backdrops uuid[];
  v_unique_promos uuid[];
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF length(trim(COALESCE(p_customer_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Customer name is required';
  END IF;

  IF p_booking_type NOT IN ('walk_in', 'booking') THEN
    RAISE EXCEPTION 'Invalid booking_type';
  END IF;

  IF p_payment_method NOT IN ('cash', 'e_wallet', 'bank', 'card') THEN
    RAISE EXCEPTION 'Invalid payment_method';
  END IF;

  IF p_payment_status NOT IN ('deposit', 'paid') THEN
    RAISE EXCEPTION 'payment_status must be deposit or paid';
  END IF;

  IF p_total_pax IS NULL OR p_total_pax < 1 THEN
    RAISE EXCEPTION 'total_pax must be at least 1';
  END IF;

  IF COALESCE(p_eligible_heads, 0) < 0 OR COALESCE(p_eligible_heads, 0) > p_total_pax THEN
    RAISE EXCEPTION 'eligible_heads must be between 0 and total_pax';
  END IF;

  IF v_manual_discount < 0 THEN
    RAISE EXCEPTION 'manual_discount_amount cannot be negative';
  END IF;

  IF v_manual_discount > 0 AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins may apply manual discounts';
  END IF;

  SELECT digital_delivery_sla_hours INTO v_sla_hours
  FROM public.studio_settings WHERE id = 1;
  v_sla_hours := COALESCE(v_sla_hours, 24);

  -- 1. Validate package (optional)
  IF p_package_id IS NOT NULL THEN
    SELECT * INTO v_pkg
    FROM public.packages
    WHERE id = p_package_id
      AND is_active = true
      AND (available_from IS NULL OR available_from <= v_today)
      AND (available_until IS NULL OR available_until >= v_today);

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected package is inactive or outside its availability window';
    END IF;

    v_pkg_price := v_pkg.price;
    v_subtotal := v_subtotal + v_pkg.price;
    v_item_count := v_item_count + 1;
  END IF;

  -- 2. Validate add-ons
  IF p_addons IS NOT NULL AND jsonb_typeof(p_addons) = 'array' THEN
    FOR v_addon_elem IN SELECT * FROM jsonb_array_elements(p_addons) LOOP
      v_addon_id := (v_addon_elem->>'addon_id')::uuid;
      v_addon_qty := COALESCE((v_addon_elem->>'quantity')::int, 0);

      IF v_addon_qty <= 0 THEN
        RAISE EXCEPTION 'Addon quantity must be positive';
      END IF;

      SELECT * INTO v_addon_rec
      FROM public.addons
      WHERE id = v_addon_id
        AND is_active = true
        AND (available_from IS NULL OR available_from <= v_today)
        AND (available_until IS NULL OR available_until >= v_today);

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Selected add-on is inactive or unavailable';
      END IF;

      IF v_addon_rec.category = 'photo_session' AND lower(v_addon_rec.name) LIKE '%backdrop%' THEN
        v_has_extra_backdrop_addon := true;
        v_extra_backdrop_qty := v_extra_backdrop_qty + v_addon_qty;
      END IF;

      IF v_addon_rec.requires_editing THEN
        v_has_editing_addon := true;
      END IF;

      v_subtotal := v_subtotal + (v_addon_rec.price * v_addon_qty);
      v_item_count := v_item_count + 1;
      v_addon_lines := array_append(
        v_addon_lines,
        format('%sx %s%s', v_addon_qty, v_addon_rec.name, CASE WHEN v_addon_rec.requires_editing THEN ' [EDITING]' ELSE '' END)
      );
    END LOOP;
  END IF;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Order must include at least one package or add-on';
  END IF;

  -- 3. Validate backdrops
  SELECT COALESCE(array_agg(DISTINCT b_id), '{}'::uuid[])
  INTO v_unique_backdrops
  FROM unnest(COALESCE(p_backdrop_ids, '{}'::uuid[])) AS b_id;

  -- Enforce the package backdrop limit (each extra-backdrop add-on unit adds one)
  IF p_package_id IS NOT NULL THEN
    IF v_pkg.included_backdrops_limit IS NOT NULL
       AND cardinality(v_unique_backdrops) > v_pkg.included_backdrops_limit + v_extra_backdrop_qty THEN
      RAISE EXCEPTION 'Too many backdrops selected (limit for this order: %)',
        v_pkg.included_backdrops_limit + v_extra_backdrop_qty;
    END IF;
  END IF;

  IF array_length(v_unique_backdrops, 1) IS NOT NULL THEN
    FOR v_backdrop_rec IN
      SELECT * FROM public.backdrops WHERE id = ANY(v_unique_backdrops)
    LOOP
      IF NOT v_backdrop_rec.is_active
         OR v_backdrop_rec.status = 'out'
         OR (v_backdrop_rec.available_from IS NOT NULL AND v_backdrop_rec.available_from > v_today)
         OR (v_backdrop_rec.available_until IS NOT NULL AND v_backdrop_rec.available_until < v_today) THEN
        RAISE EXCEPTION 'Backdrop "%" is out of stock or unavailable', v_backdrop_rec.name;
      END IF;

      IF p_package_id IS NOT NULL AND v_pkg.allowed_backdrop_ids IS NOT NULL THEN
        IF NOT (v_backdrop_rec.id = ANY(v_pkg.allowed_backdrop_ids)) AND NOT v_has_extra_backdrop_addon THEN
          RAISE EXCEPTION 'Backdrop "%" is not included in package "%"', v_backdrop_rec.name, v_pkg.name;
        END IF;
      ELSIF v_backdrop_rec.backdrop_type = 'themed' AND NOT v_has_extra_backdrop_addon THEN
        RAISE EXCEPTION 'Themed backdrop "%" requires a compatible seasonal package', v_backdrop_rec.name;
      END IF;

      v_backdrop_names := array_append(v_backdrop_names, v_backdrop_rec.name);
    END LOOP;

    IF array_length(v_backdrop_names, 1) <> array_length(v_unique_backdrops, 1) THEN
      RAISE EXCEPTION 'One or more selected backdrops do not exist';
    END IF;
  END IF;

  -- 4. Lock & validate promotions
  SELECT COALESCE(array_agg(DISTINCT pr_id), '{}'::uuid[])
  INTO v_unique_promos
  FROM unnest(COALESCE(p_promotion_ids, '{}'::uuid[])) AS pr_id;

  IF (SELECT count(*) FROM public.promotions WHERE id = ANY(v_unique_promos))
     <> cardinality(v_unique_promos) THEN
    RAISE EXCEPTION 'One or more selected promotions do not exist';
  END IF;

  IF array_length(v_unique_promos, 1) IS NOT NULL THEN
    FOR v_promo IN
      SELECT *
      FROM public.promotions
      WHERE id = ANY(v_unique_promos)
      ORDER BY id
      FOR UPDATE
    LOOP
      IF NOT v_promo.is_active
         OR (v_promo.starts_at IS NOT NULL AND v_promo.starts_at > v_today)
         OR (v_promo.ends_at IS NOT NULL AND v_promo.ends_at < v_today) THEN
        RAISE EXCEPTION 'Promotion "%" is inactive or expired', v_promo.name;
      END IF;

      IF v_promo.applies_to_categories IS NOT NULL THEN
        IF p_package_id IS NULL OR NOT (v_pkg.category = ANY(v_promo.applies_to_categories)) THEN
          RAISE EXCEPTION 'Promotion "%" does not apply to this package category', v_promo.name;
        END IF;
      END IF;

      IF v_promo.applies_to_package_ids IS NOT NULL THEN
        IF p_package_id IS NULL OR NOT (p_package_id = ANY(v_promo.applies_to_package_ids)) THEN
          RAISE EXCEPTION 'Promotion "%" does not apply to this package', v_promo.name;
        END IF;
      END IF;

      IF v_promo.requires_id AND NOT COALESCE(p_id_verified, false) THEN
        RAISE EXCEPTION 'Promotion "%" requires valid ID verification', v_promo.name;
      END IF;

      IF v_promo.max_redemptions IS NOT NULL THEN
        SELECT count(*)::int INTO v_used_count
        FROM public.order_promotions op
        JOIN public.orders o ON o.id = op.order_id
        WHERE op.promotion_id = v_promo.id
          AND o.payment_status <> 'voided';

        IF v_used_count >= v_promo.max_redemptions THEN
          RAISE EXCEPTION 'Promotion "%" has reached its maximum redemptions (%)', v_promo.name, v_promo.max_redemptions;
        END IF;
      END IF;

      IF v_promo.promo_type <> 'freebie_voucher' THEN
        v_monetary_promo_count := v_monetary_promo_count + 1;
        IF v_monetary_promo_count > 1 THEN
          RAISE EXCEPTION 'Only one monetary discount promotion may be applied per order';
        END IF;

        IF v_promo.promo_type = 'percent_per_head' THEN
          IF p_package_id IS NULL THEN
            RAISE EXCEPTION 'Per-head discount "%" requires a package', v_promo.name;
          END IF;
          IF COALESCE(p_eligible_heads, 0) < 1 THEN
            RAISE EXCEPTION 'Per-head discount "%" requires at least 1 eligible head', v_promo.name;
          END IF;
          v_this_discount := round(v_pkg_price * (p_eligible_heads::numeric / p_total_pax::numeric) * (v_promo.discount_value / 100.0), 2);
        ELSIF v_promo.promo_type = 'percent_order' THEN
          v_this_discount := round(v_subtotal * (v_promo.discount_value / 100.0), 2);
        ELSIF v_promo.promo_type = 'fixed_amount' THEN
          v_this_discount := LEAST(v_promo.discount_value, v_subtotal);
        END IF;

        v_promo_discount := v_promo_discount + v_this_discount;
      ELSE
        v_freebie_lines := array_append(v_freebie_lines, v_promo.freebie_label);
      END IF;
    END LOOP;
  END IF;

  -- 5. Compute final totals & verify payment bounds
  v_total_discount := LEAST(v_promo_discount + v_manual_discount, v_subtotal);
  v_total_amount := v_subtotal - v_total_discount;

  IF p_payment_status = 'paid' THEN
    v_effective_paid := v_total_amount;
  ELSE
    v_effective_paid := COALESCE(p_amount_paid, 0);
    IF v_effective_paid < 0 OR v_effective_paid >= v_total_amount THEN
      RAISE EXCEPTION 'Deposit amount must be >= 0 and less than total amount (%)', v_total_amount;
    END IF;
  END IF;

  -- Verify requires_paid_booking now that effective payment is known
  IF array_length(v_unique_promos, 1) IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.promotions
      WHERE id = ANY(v_unique_promos)
        AND requires_paid_booking = true
    ) AND NOT (p_booking_type = 'booking' AND v_effective_paid > 0) THEN
      RAISE EXCEPTION 'Selected early-bird promo requires a confirmed paid booking';
    END IF;
  END IF;

  -- 6. Insert order
  v_order_no := 'ORD-' || to_char(v_today, 'YYYYMMDD') || '-' || lpad(nextval('public.order_no_seq')::text, 4, '0');

  INSERT INTO public.orders (
    order_no, created_by, customer_name, booking_type, session_at,
    total_pax, eligible_heads, id_verified, payment_method, payment_status,
    subtotal_amount, discount_amount, total_amount, amount_paid,
    voucher_notes, notes, work_date
  )
  VALUES (
    v_order_no, auth.uid(), trim(p_customer_name), p_booking_type, v_session_at,
    p_total_pax, COALESCE(p_eligible_heads, 0), COALESCE(p_id_verified, false), p_payment_method, p_payment_status,
    v_subtotal, v_total_discount, v_total_amount, v_effective_paid,
    NULLIF(trim(COALESCE(p_voucher_notes, '')), ''), NULLIF(trim(COALESCE(p_notes, '')), ''), v_today
  )
  RETURNING id INTO v_order_id;

  -- 7. Insert order_items snapshots
  IF p_package_id IS NOT NULL THEN
    INSERT INTO public.order_items (
      order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
    )
    VALUES (
      v_order_id, 'package', v_pkg.id, v_pkg.name, v_pkg.price, 1, v_pkg.price
    );
  END IF;

  IF p_addons IS NOT NULL AND jsonb_typeof(p_addons) = 'array' THEN
    FOR v_addon_elem IN SELECT * FROM jsonb_array_elements(p_addons) LOOP
      v_addon_id := (v_addon_elem->>'addon_id')::uuid;
      v_addon_qty := (v_addon_elem->>'quantity')::int;
      SELECT * INTO v_addon_rec FROM public.addons WHERE id = v_addon_id;

      INSERT INTO public.order_items (
        order_id, item_type, item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total
      )
      VALUES (
        v_order_id, 'addon', v_addon_rec.id, v_addon_rec.name, v_addon_rec.price, v_addon_qty, v_addon_rec.price * v_addon_qty
      );
    END LOOP;
  END IF;

  -- 8. Insert order_backdrops
  IF array_length(v_unique_backdrops, 1) IS NOT NULL THEN
    INSERT INTO public.order_backdrops (order_id, backdrop_id, backdrop_name_snapshot)
    SELECT v_order_id, b.id, b.name
    FROM public.backdrops b
    WHERE b.id = ANY(v_unique_backdrops);
  END IF;

  -- 9. Insert order_promotions
  IF array_length(v_unique_promos, 1) IS NOT NULL THEN
    FOR v_promo IN SELECT * FROM public.promotions WHERE id = ANY(v_unique_promos) LOOP
      IF v_promo.promo_type = 'percent_per_head' THEN
        v_this_discount := round(v_pkg_price * (p_eligible_heads::numeric / p_total_pax::numeric) * (v_promo.discount_value / 100.0), 2);
      ELSIF v_promo.promo_type = 'percent_order' THEN
        v_this_discount := round(v_subtotal * (v_promo.discount_value / 100.0), 2);
      ELSIF v_promo.promo_type = 'fixed_amount' THEN
        v_this_discount := LEAST(v_promo.discount_value, v_subtotal);
      ELSE
        v_this_discount := 0;
      END IF;

      INSERT INTO public.order_promotions (
        order_id, promotion_id, promo_name_snapshot, promo_type_snapshot, discount_applied, freebie_snapshot
      )
      VALUES (
        v_order_id, v_promo.id, v_promo.name, v_promo.promo_type, v_this_discount, v_promo.freebie_label
      );
    END LOOP;
  END IF;

  -- 10. Insert initial cash-flow record
  IF v_effective_paid > 0 THEN
    INSERT INTO public.order_payments (
      order_id, amount, payment_method, payment_kind, recorded_by, work_date
    )
    VALUES (
      v_order_id, v_effective_paid, p_payment_method, 'initial', auth.uid(), v_today
    );
  END IF;

  -- 11. Auto-create linked Kanban shoot card
  IF COALESCE(p_create_task, false) THEN
    v_task_desc := concat_ws(
      E'\n',
      CASE WHEN p_package_id IS NOT NULL THEN
        format(
          'Package: %s (%s mins · %s pax) | Prints: %s strips, %s polaroid, %s postcard',
          v_pkg.name, v_pkg.duration_mins, p_total_pax,
          v_pkg.included_strips, v_pkg.included_polaroids, v_pkg.included_postcards
        )
      ELSE format('Add-on Order (%s pax)', p_total_pax) END,
      CASE WHEN p_package_id IS NOT NULL AND v_pkg.perks_summary IS NOT NULL THEN 'Perks: ' || v_pkg.perks_summary END,
      CASE WHEN array_length(v_backdrop_names, 1) IS NOT NULL THEN 'Backdrops: ' || array_to_string(v_backdrop_names, ', ') END,
      CASE WHEN array_length(v_addon_lines, 1) IS NOT NULL THEN 'Add-ons: ' || array_to_string(v_addon_lines, ', ') END,
      CASE WHEN array_length(v_freebie_lines, 1) IS NOT NULL THEN 'Freebies/Vouchers: ' || array_to_string(v_freebie_lines, ', ') END,
      CASE WHEN NULLIF(trim(COALESCE(p_voucher_notes, '')), '') IS NOT NULL THEN 'Voucher Note: ' || trim(p_voucher_notes) END,
      CASE WHEN NULLIF(trim(COALESCE(p_notes, '')), '') IS NOT NULL THEN 'Notes: ' || trim(p_notes) END
    );

    INSERT INTO public.tasks (
      title, description, task_type, shoot_stage, priority,
      scheduled_date, order_id, assignee_id, status, due_at, created_by
    )
    VALUES (
      format('%s — %s', v_order_no, trim(p_customer_name)),
      v_task_desc,
      'shoot',
      'queued',
      CASE WHEN v_has_editing_addon THEN 'urgent' ELSE 'normal' END,
      (v_session_at AT TIME ZONE v_tz)::date,
      v_order_id,
      p_task_assignee_id,
      'todo',
      COALESCE(p_due_at, v_session_at + make_interval(hours => v_sla_hours)),
      auth.uid()
    )
    RETURNING id INTO v_task_id;
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_no', v_order_no,
    'subtotal_amount', v_subtotal,
    'discount_amount', v_total_discount,
    'total_amount', v_total_amount,
    'amount_paid', v_effective_paid,
    'task_id', v_task_id
  );
END;
$$;

-- 6.4 Record Remaining Balance Payment
CREATE OR REPLACE FUNCTION public.record_order_payment(
  p_order_id uuid,
  p_additional_amount numeric,
  p_payment_method text,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order record;
  v_new_paid numeric(10,2);
  v_new_status text;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF p_payment_method NOT IN ('cash', 'e_wallet', 'bank', 'card') THEN
    RAISE EXCEPTION 'Invalid payment_method';
  END IF;

  IF p_additional_amount IS NULL OR p_additional_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.payment_status = 'voided' THEN
    RAISE EXCEPTION 'Cannot record payment on a voided order';
  END IF;

  IF v_order.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Order is already fully paid';
  END IF;

  v_new_paid := v_order.amount_paid + p_additional_amount;
  IF v_new_paid > v_order.total_amount THEN
    RAISE EXCEPTION 'Payment exceeds remaining balance (%)', (v_order.total_amount - v_order.amount_paid);
  END IF;

  v_new_status := CASE WHEN v_new_paid = v_order.total_amount THEN 'paid' ELSE 'deposit' END;

  INSERT INTO public.order_payments (
    order_id, amount, payment_method, payment_kind, recorded_by, work_date, notes
  )
  VALUES (
    p_order_id, p_additional_amount, p_payment_method, 'balance', auth.uid(), public.studio_today(), NULLIF(trim(COALESCE(p_notes, '')), '')
  );

  UPDATE public.orders
  SET amount_paid = v_new_paid,
      payment_status = v_new_status
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'amount_paid', v_new_paid,
    'remaining_balance', v_order.total_amount - v_new_paid,
    'payment_status', v_new_status
  );
END;
$$;

-- 6.5 Void Order (Admin Only — also archives linked open shoot cards)
CREATE OR REPLACE FUNCTION public.void_order(
  p_order_id uuid,
  p_void_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order record;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF length(trim(COALESCE(p_void_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'Void reason is required';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.payment_status = 'voided' THEN
    RAISE EXCEPTION 'Order is already voided';
  END IF;

  UPDATE public.orders
  SET payment_status = 'voided',
      void_reason = trim(p_void_reason),
      voided_by = auth.uid(),
      voided_at = now()
  WHERE id = p_order_id;

  -- Remove unfinished shoot cards from the active Kanban board;
  -- leave already-completed cards intact so staff output history stays accurate.
  UPDATE public.tasks
  SET is_archived = true,
      updated_at = now()
  WHERE order_id = p_order_id
    AND is_archived = false
    AND status <> 'done';
END;
$$;

-- 6.6 Update Backdrop Stock Status (Staff & Admin)
CREATE OR REPLACE FUNCTION public.update_backdrop_status(
  p_backdrop_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF p_status NOT IN ('available', 'low', 'out') THEN
    RAISE EXCEPTION 'Invalid backdrop status';
  END IF;

  UPDATE public.backdrops
  SET status = p_status
  WHERE id = p_backdrop_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Backdrop not found';
  END IF;
END;
$$;

-- 6.7 Clock In & Clock Out (Server Timestamps)
CREATE OR REPLACE FUNCTION public.clock_in(
  p_source text DEFAULT 'web'
)
RETURNS public.time_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_open record;
  v_row public.time_logs;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF p_source NOT IN ('web', 'mobile') THEN
    RAISE EXCEPTION 'Invalid clock-in source';
  END IF;

  SELECT work_date INTO v_open
  FROM public.time_logs
  WHERE user_id = auth.uid() AND clock_out IS NULL
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'You already have an open shift from %. Please clock out or contact an admin.', v_open.work_date;
  END IF;

  INSERT INTO public.time_logs (user_id, work_date, clock_in, source)
  VALUES (auth.uid(), public.studio_today(), now(), p_source)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.clock_out(
  p_break_mins int DEFAULT 0
)
RETURNS public.time_logs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_open public.time_logs;
  v_elapsed_mins numeric;
  v_row public.time_logs;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF COALESCE(p_break_mins, 0) < 0 THEN
    RAISE EXCEPTION 'break_mins cannot be negative';
  END IF;

  SELECT * INTO v_open
  FROM public.time_logs
  WHERE user_id = auth.uid() AND clock_out IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active clock-in found';
  END IF;

  v_elapsed_mins := extract(epoch FROM (now() - v_open.clock_in)) / 60.0;
  IF COALESCE(p_break_mins, 0) >= v_elapsed_mins THEN
    RAISE EXCEPTION 'Break duration must be less than elapsed shift duration';
  END IF;

  UPDATE public.time_logs
  SET clock_out = now(),
      break_mins = COALESCE(p_break_mins, 0)
  WHERE id = v_open.id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 6.8 Daily Attendance Summary (Split-Shift Safe + Override Precedence)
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

-- 6.9 Compute Daily-Rate Payroll Preview (Admin Only)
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
  v_items jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_start > p_end THEN
    RAISE EXCEPTION 'p_start must be <= p_end';
  END IF;

  SELECT count(*)::int INTO v_open_count
  FROM public.time_logs
  WHERE work_date BETWEEN p_start AND p_end
    AND clock_out IS NULL;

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
      bool_or(a.has_open_log) AS has_open_log
    FROM att a
    GROUP BY a.user_id
  ),
  adj_by_user AS (
    SELECT
      pa.user_id,
      COALESCE(SUM(pa.amount) FILTER (WHERE pa.type IN ('bonus', 'overtime', 'commission', 'holiday_premium')), 0)::numeric(10,2) AS additions_total,
      COALESCE(SUM(pa.amount) FILTER (WHERE pa.type IN ('late_deduction', 'cash_advance', 'other_deduction')), 0)::numeric(10,2) AS deductions_total
    FROM public.payroll_adjustments pa
    WHERE pa.effective_date BETWEEN p_start AND p_end
    GROUP BY pa.user_id
  ),
  eligible_users AS (
    SELECT p.id, p.full_name, p.role, p.daily_rate, p.is_active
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
      'daily_rate', u.daily_rate,
      'full_days_count', COALESCE(au.full_days_count, 0),
      'half_days_count', COALESCE(au.half_days_count, 0),
      'override_days_count', COALESCE(au.override_days_count, 0),
      'paid_days_total', COALESCE(au.paid_days_total, 0),
      'total_worked_hours', COALESCE(au.total_worked_hours, 0),
      'base_pay', round(COALESCE(au.paid_days_total, 0) * u.daily_rate, 2),
      'additions_total', COALESCE(aj.additions_total, 0),
      'deductions_total', COALESCE(aj.deductions_total, 0),
      'net_estimated_pay', round(COALESCE(au.paid_days_total, 0) * u.daily_rate, 2) + COALESCE(aj.additions_total, 0) - COALESCE(aj.deductions_total, 0),
      'has_open_log', COALESCE(au.has_open_log, false)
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
    'items', v_items
  );
END;
$$;

-- 6.10 Finalize Payroll Run (Snapshots Daily Rates)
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
  v_run_id uuid;
  v_item jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payroll_runs
    WHERE period_start = p_start AND period_end = p_end
  ) THEN
    RAISE EXCEPTION 'A payroll run already exists for % to %', p_start, p_end;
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

-- 6.11 Dashboard Summary (Admin Only)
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
  v_booked numeric(10,2);
  v_collected numeric(10,2);
  v_outstanding numeric(10,2);
  v_order_count int;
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

  IF p_start > p_end THEN
    RAISE EXCEPTION 'p_start must be <= p_end';
  END IF;

  -- Booked KPIs (orders created in range, excluding voided)
  SELECT
    COALESCE(SUM(total_amount) FILTER (WHERE payment_status <> 'voided'), 0),
    COALESCE(SUM(total_amount - amount_paid) FILTER (WHERE payment_status <> 'voided'), 0),
    count(*) FILTER (WHERE payment_status <> 'voided'),
    COALESCE(SUM(discount_amount) FILTER (WHERE payment_status <> 'voided'), 0),
    count(*) FILTER (WHERE payment_status = 'voided')
  INTO v_booked, v_outstanding, v_order_count, v_total_discounts, v_voided_count
  FROM public.orders
  WHERE work_date BETWEEN p_start AND p_end;

  v_aov := CASE WHEN v_order_count > 0 THEN round(v_booked / v_order_count, 2) ELSE 0 END;

  -- Collected Cash KPI (from order_payments received in range on non-voided orders)
  SELECT COALESCE(SUM(op.amount), 0)
  INTO v_collected
  FROM public.order_payments op
  JOIN public.orders o ON o.id = op.order_id
  WHERE op.work_date BETWEEN p_start AND p_end
    AND o.payment_status <> 'voided';

  -- Estimated Labor Cost in range
  WITH att_cost AS (
    SELECT COALESCE(SUM(round(a.day_credit * a.multiplier * p.daily_rate, 2)), 0) AS base_cost
    FROM public.get_daily_attendance_summary(p_start, p_end, NULL) a
    JOIN public.profiles p ON p.id = a.user_id
  ),
  adj_cost AS (
    SELECT
      COALESCE(SUM(amount) FILTER (WHERE type IN ('bonus', 'overtime', 'commission', 'holiday_premium')), 0)
      - COALESCE(SUM(amount) FILTER (WHERE type IN ('late_deduction', 'cash_advance', 'other_deduction')), 0) AS net_adj
    FROM public.payroll_adjustments
    WHERE effective_date BETWEEN p_start AND p_end
  )
  SELECT COALESCE(ac.base_cost, 0) + COALESCE(aj.net_adj, 0)
  INTO v_labor_cost
  FROM att_cost ac, adj_cost aj;

  v_labor_pct := CASE WHEN v_booked > 0 THEN round((v_labor_cost / v_booked) * 100.0, 2) ELSE 0 END;

  -- Daily Trend (gap-filled)
  WITH days AS (
    SELECT gs::date AS d FROM generate_series(p_start, p_end, interval '1 day') gs
  ),
  daily_booked AS (
    SELECT work_date AS d, COALESCE(SUM(total_amount), 0) AS booked, count(*)::int AS orders
    FROM public.orders
    WHERE work_date BETWEEN p_start AND p_end AND payment_status <> 'voided'
    GROUP BY work_date
  ),
  daily_collected AS (
    SELECT op.work_date AS d, COALESCE(SUM(op.amount), 0) AS collected
    FROM public.order_payments op
    JOIN public.orders o ON o.id = op.order_id
    WHERE op.work_date BETWEEN p_start AND p_end AND o.payment_status <> 'voided'
    GROUP BY op.work_date
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'date', days.d,
      'booked', COALESCE(db.booked, 0),
      'collected', COALESCE(dc.collected, 0),
      'orders', COALESCE(db.orders, 0)
    ) ORDER BY days.d ASC
  ), '[]'::jsonb)
  INTO v_daily_trend
  FROM days
  LEFT JOIN daily_booked db ON db.d = days.d
  LEFT JOIN daily_collected dc ON dc.d = days.d;

  -- Booking Split
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('booking_type', booking_type, 'orders', cnt, 'revenue', rev)
  ), '[]'::jsonb)
  INTO v_booking_split
  FROM (
    SELECT booking_type, count(*)::int AS cnt, COALESCE(SUM(total_amount), 0) AS rev
    FROM public.orders
    WHERE work_date BETWEEN p_start AND p_end AND payment_status <> 'voided'
    GROUP BY booking_type
  ) s;

  -- Top Packages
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

  -- Top Add-ons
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

  -- Backdrop Stats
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

  -- Promo Stats
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('name', pname, 'promo_type', ptype, 'redemptions', cnt, 'max_redemptions', max_red, 'total_discount', tot_disc)
    ORDER BY cnt DESC, tot_disc DESC
  ), '[]'::jsonb)
  INTO v_promo_stats
  FROM (
    SELECT
      op.promo_name_snapshot AS pname,
      op.promo_type_snapshot AS ptype,
      count(*)::int AS cnt,
      pr.max_redemptions AS max_red,
      COALESCE(SUM(op.discount_applied), 0) AS tot_disc
    FROM public.order_promotions op
    JOIN public.orders o ON o.id = op.order_id
    LEFT JOIN public.promotions pr ON pr.id = op.promotion_id
    WHERE o.work_date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY op.promo_name_snapshot, op.promo_type_snapshot, pr.max_redemptions
  ) s;

  -- Payment Method Split (from order_payments received in range)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('method', payment_method, 'collected', col, 'count', cnt)
    ORDER BY col DESC
  ), '[]'::jsonb)
  INTO v_payment_split
  FROM (
    SELECT op.payment_method, COALESCE(SUM(op.amount), 0) AS col, count(*)::int AS cnt
    FROM public.order_payments op
    JOIN public.orders o ON o.id = op.order_id
    WHERE op.work_date BETWEEN p_start AND p_end
      AND o.payment_status <> 'voided'
    GROUP BY op.payment_method
  ) s;

  -- Staff Stats (separate daily/ops vs shoot tasks; turnaround strictly on order-linked shoots)
  WITH att AS (
    SELECT user_id, COALESCE(SUM(day_credit * multiplier), 0)::numeric(6,2) AS paid_days
    FROM public.get_daily_attendance_summary(p_start, p_end, NULL)
    GROUP BY user_id
  ),
  task_stats AS (
    SELECT
      t.assignee_id AS user_id,
      count(*) FILTER (WHERE t.task_type IN ('daily', 'ops'))::int AS done_daily_ops,
      count(*) FILTER (WHERE t.task_type = 'shoot')::int AS done_shoots,
      round(AVG(
        extract(epoch FROM (t.completed_at - o.created_at)) / 60.0
      ) FILTER (WHERE t.task_type = 'shoot' AND t.order_id IS NOT NULL AND o.id IS NOT NULL)::numeric, 1) AS avg_turnaround_mins
    FROM public.tasks t
    LEFT JOIN public.orders o ON o.id = t.order_id
    WHERE t.is_archived = false
      AND t.status = 'done'
      AND t.completed_at IS NOT NULL
      AND (t.completed_at AT TIME ZONE public.studio_tz())::date BETWEEN p_start AND p_end
    GROUP BY t.assignee_id
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'user_id', p.id,
      'full_name', p.full_name,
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

-- 6.12 Move Task Status & Sync Shoot Stage
CREATE OR REPLACE FUNCTION public.move_task_status(
  p_task_id uuid,
  p_status text,
  p_position int DEFAULT NULL,
  p_shoot_stage text DEFAULT NULL
)
RETURNS public.tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_task public.tasks;
  v_new_status text := p_status;
  v_new_stage text;
  v_row public.tasks;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF p_status NOT IN ('todo', 'in_progress', 'ready_review', 'done') THEN
    RAISE EXCEPTION 'Invalid task status';
  END IF;

  SELECT * INTO v_task
  FROM public.tasks
  WHERE id = p_task_id AND is_archived = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found';
  END IF;

  IF NOT public.is_admin() AND v_task.assignee_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Unauthorized: you can only move tasks assigned to you';
  END IF;

  IF v_task.task_type <> 'shoot' THEN
    IF p_shoot_stage IS NOT NULL THEN
      RAISE EXCEPTION 'Non-shoot tasks cannot have a shoot_stage';
    END IF;
    v_new_stage := NULL;
  ELSE
    v_new_stage := COALESCE(p_shoot_stage, v_task.shoot_stage);
    IF p_shoot_stage IS NOT NULL THEN
      IF p_shoot_stage NOT IN ('queued', 'shooting', 'editing', 'printing_qa', 'ready_pickup') THEN
        RAISE EXCEPTION 'Invalid shoot_stage';
      END IF;
      IF p_status <> 'done' THEN
        v_new_status := CASE p_shoot_stage
          WHEN 'queued' THEN 'todo'
          WHEN 'ready_pickup' THEN 'ready_review'
          ELSE 'in_progress'
        END;
      END IF;
    END IF;
  END IF;

  UPDATE public.tasks
  SET status = v_new_status,
      shoot_stage = v_new_stage,
      position = COALESCE(p_position, position),
      completed_at = CASE
        WHEN v_new_status = 'done' THEN COALESCE(completed_at, now())
        ELSE NULL
      END,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 6.13 Spawn Daily Routine Tasks (Idempotent)
CREATE OR REPLACE FUNCTION public.spawn_daily_tasks(
  p_target_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_date date := COALESCE(p_target_date, public.studio_today());
  v_dow int := extract(isodow FROM v_date)::int;
  v_created int := 0;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  WITH inserted AS (
    INSERT INTO public.tasks (
      title, description, task_type, shoot_stage, priority,
      scheduled_date, template_id, assignee_id, status, position, created_by
    )
    SELECT
      tt.title,
      tt.description,
      tt.task_type,
      NULL,
      tt.priority,
      v_date,
      tt.id,
      tt.default_assignee_id,
      'todo',
      tt.sort_order * 100,
      auth.uid()
    FROM public.task_templates tt
    WHERE tt.is_active = true
      AND v_dow = ANY(tt.days_of_week)
    ON CONFLICT (template_id, scheduled_date)
      WHERE template_id IS NOT NULL AND is_archived = false
    DO NOTHING
    RETURNING id
  )
  SELECT count(*)::int INTO v_created FROM inserted;

  RETURN jsonb_build_object('target_date', v_date, 'created_count', v_created);
END;
$$;

-- 6.14 Claim Unassigned Active Task
CREATE OR REPLACE FUNCTION public.claim_unassigned_task(
  p_task_id uuid
)
RETURNS public.tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.tasks;
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  UPDATE public.tasks
  SET assignee_id = auth.uid(),
      updated_at = now()
  WHERE id = p_task_id
    AND assignee_id IS NULL
    AND is_archived = false
    AND status <> 'done'
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task is already assigned, completed, or unavailable';
  END IF;

  RETURN v_row;
END;
$$;

-- ============================================================================
-- 7. FUNCTION EXECUTE PERMISSIONS
-- ============================================================================

REVOKE ALL ON FUNCTION public.studio_tz() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.studio_today() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_order(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_staff_directory() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_active_promotions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_pos_order(uuid, jsonb, uuid[], text, text, timestamptz, int, text, text, numeric, uuid[], int, boolean, text, numeric, text, boolean, uuid, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_order_payment(uuid, numeric, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_order(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_backdrop_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clock_in(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.clock_out(int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_daily_attendance_summary(date, date, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.compute_payroll_preview(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_payroll_run(date, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_dashboard_summary(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.move_task_status(uuid, text, int, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spawn_daily_tasks(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_unassigned_task(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.studio_tz() TO authenticated;
GRANT EXECUTE ON FUNCTION public.studio_today() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_order(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_directory() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_active_promotions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_pos_order(uuid, jsonb, uuid[], text, text, timestamptz, int, text, text, numeric, uuid[], int, boolean, text, numeric, text, boolean, uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_payment(uuid, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_order(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_backdrop_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clock_in(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clock_out(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_daily_attendance_summary(date, date, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_payroll_preview(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_payroll_run(date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.move_task_status(uuid, text, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spawn_daily_tasks(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_unassigned_task(uuid) TO authenticated;

-- ============================================================================
-- 8. TABLE PRIVILEGES (required for the Data API; RLS still limits rows)
-- ============================================================================

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT INSERT, UPDATE ON public.profiles TO authenticated;
GRANT UPDATE ON public.studio_settings TO authenticated;
GRANT INSERT, UPDATE, DELETE ON
  public.packages, public.addons, public.backdrops, public.promotions,
  public.shifts, public.time_logs, public.attendance_overrides,
  public.payroll_adjustments, public.task_templates, public.tasks
TO authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;