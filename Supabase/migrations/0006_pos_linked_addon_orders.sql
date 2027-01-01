-- ============================================================================
-- 24 Studios Ops — POS Linked Mid-Shoot Add-On Orders
-- Migration: 0006_pos_linked_addon_orders.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0005):
--   1. Adds nullable parent_order_id FK, self-reference CHECK constraint, and
--      partial index on public.orders.
--   2. Adds get_linkable_pos_orders(p_search text) RPC returning safe
--      operational fields only (no financial totals) for today's / open-deposit
--      non-voided parent orders.
--   3. Drops the exact 19-arg create_pos_order signature from 0002 and
--      recreates it with p_parent_order_id uuid DEFAULT NULL (preventing
--      PostgREST PGRST203 overload ambiguity), enforcing add-on-only linked
--      orders and auto-appending mid-shoot add-ons to the parent order's
--      active Kanban shoot card when p_create_task is false.
-- ============================================================================

-- 1. Column, constraint & partial index on public.orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS parent_order_id uuid REFERENCES public.orders(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'orders_parent_not_self'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_parent_not_self
      CHECK (parent_order_id IS DISTINCT FROM id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_orders_parent_order_id
  ON public.orders (parent_order_id)
  WHERE parent_order_id IS NOT NULL;

-- 2. Safe operational lookup RPC for linkable parent orders
CREATE OR REPLACE FUNCTION public.get_linkable_pos_orders(
  p_search text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  order_no text,
  customer_name text,
  booking_type text,
  payment_status text,
  session_at timestamptz,
  work_date date,
  package_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := public.studio_today();
  v_tz text := public.studio_tz();
  v_q text := NULLIF(trim(COALESCE(p_search, '')), '');
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.order_no,
    o.customer_name,
    o.booking_type,
    o.payment_status,
    o.session_at,
    o.work_date,
    (
      SELECT oi.item_name_snapshot
      FROM public.order_items oi
      WHERE oi.order_id = o.id
        AND oi.item_type = 'package'
      ORDER BY oi.id ASC
      LIMIT 1
    ) AS package_name
  FROM public.orders o
  WHERE o.payment_status <> 'voided'
    AND o.parent_order_id IS NULL
    AND (
      o.work_date = v_today
      OR (o.session_at AT TIME ZONE v_tz)::date = v_today
      OR o.payment_status = 'deposit'
    )
    AND (
      v_q IS NULL
      OR o.order_no ILIKE '%' || v_q || '%'
      OR o.customer_name ILIKE '%' || v_q || '%'
    )
  ORDER BY o.created_at DESC
  LIMIT 60;
END;
$$;

-- 3. Drop old 19-arg signature to prevent PostgREST PGRST203 overload ambiguity
DROP FUNCTION IF EXISTS public.create_pos_order(
  uuid, jsonb, uuid[], text, text, timestamptz, int, text, text, numeric,
  uuid[], int, boolean, text, numeric, text, boolean, uuid, timestamptz
);

-- 4. Recreate create_pos_order with p_parent_order_id uuid DEFAULT NULL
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
  p_due_at timestamptz DEFAULT NULL,
  p_parent_order_id uuid DEFAULT NULL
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
  v_parent_order public.orders%ROWTYPE;
  v_parent_task record;
  v_parent_task_updated boolean := false;
  v_append_line text;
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

  -- 0. Validate linked parent order (mid-shoot add-on orders)
  IF p_parent_order_id IS NOT NULL THEN
    IF p_package_id IS NOT NULL THEN
      RAISE EXCEPTION 'Linked mid-shoot orders can only contain add-ons';
    END IF;

    SELECT * INTO v_parent_order
    FROM public.orders
    WHERE id = p_parent_order_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Linked parent order not found';
    END IF;

    IF v_parent_order.payment_status = 'voided' THEN
      RAISE EXCEPTION 'Cannot link add-ons to a voided order';
    END IF;

    IF v_parent_order.parent_order_id IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot link to another child add-on order; select the original parent order';
    END IF;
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

  IF array_length(v_unique_promos, 1) IS NOT NULL AND p_package_id IS NOT NULL AND NOT v_pkg.allow_promotions THEN
    RAISE EXCEPTION 'Selected package "%" is not eligible for discounts or vouchers', v_pkg.name;
  END IF;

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
    voucher_notes, notes, work_date, parent_order_id
  )
  VALUES (
    v_order_no, auth.uid(), trim(p_customer_name), p_booking_type, v_session_at,
    p_total_pax, COALESCE(p_eligible_heads, 0), COALESCE(p_id_verified, false), p_payment_method, p_payment_status,
    v_subtotal, v_total_discount, v_total_amount, v_effective_paid,
    NULLIF(trim(COALESCE(p_voucher_notes, '')), ''), NULLIF(trim(COALESCE(p_notes, '')), ''), v_today,
    p_parent_order_id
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

  -- 11. Kanban handoff: spawn new card OR append mid-shoot add-ons to parent's active shoot card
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
  ELSIF p_parent_order_id IS NOT NULL AND array_length(v_addon_lines, 1) IS NOT NULL THEN
    SELECT id, description, priority INTO v_parent_task
    FROM public.tasks
    WHERE order_id = p_parent_order_id
      AND is_archived = false
      AND status <> 'done'
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      v_append_line := concat_ws(
        ' | ',
        format('Mid-shoot Add-on (%s): %s', v_order_no, array_to_string(v_addon_lines, ', ')),
        CASE WHEN array_length(v_backdrop_names, 1) IS NOT NULL THEN 'Backdrops: ' || array_to_string(v_backdrop_names, ', ') END
      );

      UPDATE public.tasks
      SET description = concat_ws(
            E'\n',
            NULLIF(trim(COALESCE(description, '')), ''),
            v_append_line
          ),
          priority = CASE WHEN v_has_editing_addon THEN 'urgent' ELSE priority END,
          updated_at = now()
      WHERE id = v_parent_task.id;

      v_parent_task_updated := true;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_no', v_order_no,
    'parent_order_id', p_parent_order_id,
    'subtotal_amount', v_subtotal,
    'discount_amount', v_total_discount,
    'total_amount', v_total_amount,
    'amount_paid', v_effective_paid,
    'task_id', v_task_id,
    'parent_task_updated', v_parent_task_updated
  );
END;
$$;

-- 5. Execute permissions
REVOKE ALL ON FUNCTION public.get_linkable_pos_orders(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_pos_order(uuid, jsonb, uuid[], text, text, timestamptz, int, text, text, numeric, uuid[], int, boolean, text, numeric, text, boolean, uuid, timestamptz, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_linkable_pos_orders(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_pos_order(uuid, jsonb, uuid[], text, text, timestamptz, int, text, text, numeric, uuid[], int, boolean, text, numeric, text, boolean, uuid, timestamptz, uuid) TO authenticated;
