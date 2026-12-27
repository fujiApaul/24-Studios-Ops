-- ============================================================================
-- 24 Studios Ops — Seed Data (Idempotent)
-- File: supabase/seed.sql
-- ============================================================================

-- 1. Studio Settings
INSERT INTO public.studio_settings (
  id, studio_name, timezone, currency_code,
  default_reservation_fee, digital_delivery_sla_hours,
  half_day_min_hours, full_day_min_hours, auto_create_kanban_on_order
)
VALUES (
  1, '24 Studios', 'Asia/Manila', 'PHP',
  300.00, 24,
  3.00, 6.00, true
)
ON CONFLICT (id) DO NOTHING;

-- 2. Backdrops (14 Solid + 3 Christmas Themed)
INSERT INTO public.backdrops (
  id, name, backdrop_type, hex_color, status, available_from, available_until, is_active, sort_order
)
VALUES
  -- Solid Colors
  ('20000000-0000-4000-8000-000000000001', 'Matcha',          'solid',  '#B5D189', 'available', NULL, NULL, true, 1),
  ('20000000-0000-4000-8000-000000000002', 'Sky Blue',        'solid',  '#9BD1E5', 'available', NULL, NULL, true, 2),
  ('20000000-0000-4000-8000-000000000003', 'Baby Pink',       'solid',  '#F1A9BA', 'available', NULL, NULL, true, 3),
  ('20000000-0000-4000-8000-000000000004', 'Thistle',         'solid',  '#65549A', 'available', NULL, NULL, true, 4),
  ('20000000-0000-4000-8000-000000000005', 'Yellow',          'solid',  '#F8B822', 'available', NULL, NULL, true, 5),
  ('20000000-0000-4000-8000-000000000006', 'Scarlet',         'solid',  '#E3261E', 'available', NULL, NULL, true, 6),
  ('20000000-0000-4000-8000-000000000007', 'Pongee',          'solid',  '#D8B18B', 'available', NULL, NULL, true, 7),
  ('20000000-0000-4000-8000-000000000008', 'Light Gray',      'solid',  '#E6E6E6', 'available', NULL, NULL, true, 8),
  ('20000000-0000-4000-8000-000000000009', 'Beige',           'solid',  '#B0866B', 'available', NULL, NULL, true, 9),
  ('20000000-0000-4000-8000-000000000010', 'Slate Gray',      'solid',  '#B0ACB0', 'available', NULL, NULL, true, 10),
  ('20000000-0000-4000-8000-000000000011', 'Cocoa',           'solid',  '#523225', 'available', NULL, NULL, true, 11),
  ('20000000-0000-4000-8000-000000000012', 'Dove Gray',       'solid',  '#5E5D61', 'available', NULL, NULL, true, 12),
  ('20000000-0000-4000-8000-000000000013', 'White',           'solid',  '#FFFFFF', 'available', NULL, NULL, true, 13),
  ('20000000-0000-4000-8000-000000000014', 'Black',           'solid',  '#0A0A0A', 'available', NULL, NULL, true, 14),
  -- Seasonal Christmas Themed Backdrops
  ('20000000-0000-4000-8000-000000000101', 'Merry in Velvet', 'themed', '#6E1128', 'available', '2026-12-01', '2026-12-31', true, 101),
  ('20000000-0000-4000-8000-000000000102', 'Peek-a-Boo',      'themed', '#D8B88A', 'available', '2026-12-01', '2026-12-31', true, 102),
  ('20000000-0000-4000-8000-000000000103', 'Santa''s Surprise','themed', '#1F5A38', 'available', '2026-12-01', '2026-12-31', true, 103)
ON CONFLICT (id) DO NOTHING;

-- 3. Packages (11 Regular + 4 Seasonal Christmas Examples)
INSERT INTO public.packages (
  id, name, category, price, duration_mins, min_pax, max_pax, included_pets,
  included_backdrops_limit, allowed_backdrop_ids,
  included_strips, included_polaroids, included_postcards,
  perks_summary, badge_label, available_from, available_until, allow_promotions, is_active, sort_order
)
VALUES
  -- Solo to Duo
  ('10000000-0000-4000-8000-000000000001', 'Quick Snap',   'solo_duo', 350.00,  10, 1, 2, 1, 1,    NULL, 2, 0, 0, 'Unli use of props; All digital copies', NULL, NULL, NULL, false, true, 1),
  ('10000000-0000-4000-8000-000000000002', 'Classic Duo',  'solo_duo', 500.00,  20, 1, 2, 1, 2,    NULL, 2, 1, 0, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 2),
  ('10000000-0000-4000-8000-000000000003', 'Gold Duo',     'solo_duo', 700.00,  30, 1, 2, 1, NULL, NULL, 2, 1, 1, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 3),
  ('10000000-0000-4000-8000-000000000004', 'Platinum Duo', 'solo_duo', 900.00,  45, 1, 2, 1, NULL, NULL, 2, 2, 1, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 4),
  ('10000000-0000-4000-8000-000000000005', 'Diamond Duo',  'solo_duo', 1200.00, 60, 1, 2, 1, NULL, NULL, 2, 2, 2, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 5),

  -- Group
  ('10000000-0000-4000-8000-000000000006', 'Classic Group',      'group', 1100.00, 30, 1, 5, 1, NULL, NULL, 4, 2, 0, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 10),
  ('10000000-0000-4000-8000-000000000007', 'Diamond Group',      'group', 1500.00, 60, 1, 5, 1, NULL, NULL, 4, 2, 1, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 11),
  ('10000000-0000-4000-8000-000000000008', 'Classic Group Plus', 'group', 1400.00, 30, 1, 8, 1, NULL, NULL, 4, 2, 2, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 12),
  ('10000000-0000-4000-8000-000000000009', 'Diamond Group Plus', 'group', 2000.00, 60, 1, 8, 1, NULL, NULL, 4, 2, 3, 'Unli use of props; All digital copies', NULL, NULL, NULL, true, true, 13),

  -- Birthday
  ('10000000-0000-4000-8000-000000000010', 'Classic Birthday', 'birthday', 850.00,  30, 1, 1, 1, NULL, NULL, 2, 2, 2, 'Unli use of props; All digital copies; Free 1 gift; Free 1-2 number balloons', NULL, NULL, NULL, true, true, 20),
  ('10000000-0000-4000-8000-000000000011', 'Premium Birthday', 'birthday', 1300.00, 60, 1, 1, 1, NULL, NULL, 4, 4, 2, 'Unli use of props; All digital copies; Free 1 gift; Free 1-2 number balloons', NULL, NULL, NULL, true, true, 21),

  -- Seasonal Christmas Packages
  ('10000000-0000-4000-8000-000000000101', 'Merry in Velvet',  'seasonal', 999.00,  15, 1, 2, 1, 1,
    ARRAY['20000000-0000-4000-8000-000000000101'::uuid],
    0, 2, 1, 'Merry in Velvet backdrop; Free 1 gift; All digital copies', 'Christmas Promo', '2026-12-01', '2026-12-31', true, true, 30),

  ('10000000-0000-4000-8000-000000000102', 'Peek-a-Boo',       'seasonal', 700.00,  15, 1, 4, 1, 1,
    ARRAY['20000000-0000-4000-8000-000000000102'::uuid],
    2, 0, 0, 'Peek-a-Boo backdrop; Free 1 gift; All digital copies', 'Christmas Promo', '2026-12-01', '2026-12-31', true, true, 31),

  ('10000000-0000-4000-8000-000000000103', 'Santa''s Surprise','seasonal', 850.00,  15, 1, 4, 1, 1,
    ARRAY['20000000-0000-4000-8000-000000000103'::uuid],
    2, 0, 0, 'Santa''s Surprise backdrop; Free 1 gift; All digital copies', 'Christmas Promo', '2026-12-01', '2026-12-31', true, true, 32),

  ('10000000-0000-4000-8000-000000000104', 'Merry Together',   'seasonal', 1300.00, 25, 1, 2, 1, 2,
    ARRAY['20000000-0000-4000-8000-000000000101'::uuid, '20000000-0000-4000-8000-000000000102'::uuid, '20000000-0000-4000-8000-000000000103'::uuid],
    2, 1, 1, 'Merry in Velvet (15 mins) + choice of Peek-a-Boo or Santa''s Surprise (10 mins); Free 1 gift; All digital copies', 'Christmas Promo', '2026-12-01', '2026-12-31', true, true, 33)
ON CONFLICT (id) DO NOTHING;

-- 4. Add-ons (13 Items Across 4 Categories)
INSERT INTO public.addons (
  id, name, category, price, requires_editing, is_active, sort_order
)
VALUES
  -- Photo Session
  ('30000000-0000-4000-8000-000000000001', 'Additional Ten (10) Minutes',     'photo_session', 200.00, false, true, 1),
  ('30000000-0000-4000-8000-000000000002', 'Additional Backdrop Color',       'photo_session', 100.00, false, true, 2),
  -- Pax
  ('30000000-0000-4000-8000-000000000003', 'Additional Pax',                  'pax',           150.00, false, true, 10),
  ('30000000-0000-4000-8000-000000000004', 'Additional Pet',                  'pax',           150.00, false, true, 11),
  -- Extra Prints
  ('30000000-0000-4000-8000-000000000005', '4 Wallet Size Prints',            'extra_prints',  100.00, false, true, 20),
  ('30000000-0000-4000-8000-000000000006', '2 Photo Strip Prints',            'extra_prints',  100.00, false, true, 21),
  ('30000000-0000-4000-8000-000000000007', '2 Polaroid Prints',               'extra_prints',  100.00, false, true, 22),
  ('30000000-0000-4000-8000-000000000008', '1 Postcard Print',                'extra_prints',  100.00, false, true, 23),
  ('30000000-0000-4000-8000-000000000009', '1 A4 Size Print',                 'extra_prints',  200.00, false, true, 24),
  ('30000000-0000-4000-8000-000000000010', 'Magnetic Print',                  'extra_prints',  100.00, false, true, 25),
  -- Others
  ('30000000-0000-4000-8000-000000000011', '12 Monochromatic Edited Photos',  'others',        150.00, true,  true, 30),
  ('30000000-0000-4000-8000-000000000012', 'Toga',                            'others',        150.00, false, true, 31),
  ('30000000-0000-4000-8000-000000000013', '32" Number Balloon',              'others',         50.00, false, true, 32)
ON CONFLICT (id) DO NOTHING;

-- 5. Sample Promotions, Per-Head Discounts & Capped Freebies
INSERT INTO public.promotions (
  id, name, code, promo_type, discount_value, freebie_label,
  applies_to_categories, applies_to_package_ids,
  requires_id, requires_paid_booking, max_redemptions,
  starts_at, ends_at, is_active
)
VALUES
  ('40000000-0000-4000-8000-000000000001', 'Student ID Per-Head Discount (10%)', 'STU10', 'percent_per_head', 10.00, NULL,
    NULL, NULL, true, false, NULL, NULL, NULL, true),

  ('40000000-0000-4000-8000-000000000002', 'Attendee Voucher: +5 Mins Photo Session', 'VOUCH5M', 'freebie_voucher', 0,
    'Additional 5 Minutes Photo Session Voucher',
    NULL, NULL, false, false, NULL, NULL, NULL, true),

  ('40000000-0000-4000-8000-000000000003', 'Attendee Voucher: 1 Postcard Print', 'VOUCHPC', 'freebie_voucher', 0,
    'One (1) Piece Postcard Print Voucher',
    NULL, NULL, false, false, NULL, NULL, NULL, true),

  ('40000000-0000-4000-8000-000000000004', 'Early Paid Booking: FREE Coin Purse (First 30 Solo/Duo)', 'EARLYPURSE', 'freebie_voucher', 0,
    'FREE Coin Purse',
    ARRAY['solo_duo'], NULL, false, true, 30, NULL, NULL, true),

  ('40000000-0000-4000-8000-000000000005', 'Early Paid Booking: FREE Umbrella (First 15 Group)', 'EARLYUMB', 'freebie_voucher', 0,
    'FREE Umbrella',
    ARRAY['group'], NULL, false, true, 15, NULL, NULL, true)
ON CONFLICT (id) DO NOTHING;

-- 6. Sample Daily Studio Routine Templates
INSERT INTO public.task_templates (
  id, title, description, task_type, priority, days_of_week, is_active, sort_order
)
VALUES
  ('50000000-0000-4000-8000-000000000001', 'Opening Check: Lights, Camera & Tether', 'Verify strobes, remote shutter batteries, printer paper/ribbon, and backdrop rolls.', 'daily', 'urgent', '{1,2,3,4,5,6,7}', true, 1),
  ('50000000-0000-4000-8000-000000000002', 'Check Confirmed Bookings & Open Deposits', 'Review today''s booked sessions, backdrop setup sequence, and pending reservation balances.', 'daily', 'normal', '{1,2,3,4,5,6,7}', true, 2),
  ('50000000-0000-4000-8000-000000000003', 'Sanitize Props, Stools & Waiting Area', 'Wipe down stools, glasses, props, and tidy the waiting area.', 'daily', 'normal', '{1,2,3,4,5,6,7}', true, 3),
  ('50000000-0000-4000-8000-000000000004', 'Audit 24h Google Drive Soft-Copy Uploads', 'Confirm all yesterday''s sessions have shared Drive links sent within 24 hours.', 'daily', 'urgent', '{1,2,3,4,5,6,7}', true, 4),
  ('50000000-0000-4000-8000-000000000005', 'Closing: Cash Drawer Count & Equipment Off', 'Reconcile cash vs. POS daily collected report, power off lights/printers, roll up backdrops.', 'daily', 'urgent', '{1,2,3,4,5,6,7}', true, 5)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- FIRST-ADMIN BOOTSTRAP (Run manually AFTER creating your user in Auth -> Users)
-- ============================================================================
-- UPDATE public.profiles
-- SET role = 'admin', is_active = true
-- WHERE email = 'your-admin@email.com';