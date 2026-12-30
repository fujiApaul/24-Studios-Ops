-- ============================================================================
-- 24 Studios Ops — Personal Staff Schedule Colors
-- Migration: 0004_staff_schedule_color.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0003):
--   1. Adds nullable schedule_color column to public.profiles constrained to
--      the curated 8-color studio palette.
--   2. Recreates public.get_staff_directory() to include schedule_color
--      (never exposes daily_rate or email).
--   3. Adds Admin-only SECURITY DEFINER RPC update_staff_schedule_color().
-- ============================================================================

-- 1. Add schedule_color column + idempotent check constraint on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS schedule_color text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'profiles_schedule_color_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_schedule_color_check
      CHECK (
        schedule_color IS NULL
        OR schedule_color IN (
          'slate_blue',
          'forest_teal',
          'warm_ochre',
          'muted_plum',
          'terracotta',
          'indigo',
          'olive_sage',
          'deep_rose'
        )
      );
  END IF;
END
$$;

-- 2. Recreate get_staff_directory() with schedule_color column
--    (DROP required because RETURNS TABLE signature changed)
DROP FUNCTION IF EXISTS public.get_staff_directory();

CREATE OR REPLACE FUNCTION public.get_staff_directory()
RETURNS TABLE (
  id uuid,
  full_name text,
  role text,
  is_active boolean,
  schedule_color text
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
  SELECT p.id, p.full_name, p.role, p.is_active, p.schedule_color
  FROM public.profiles p
  WHERE p.is_active = true
  ORDER BY p.full_name ASC;
END;
$$;

-- 3. Admin-only RPC to persist a staff member's personal schedule color
CREATE OR REPLACE FUNCTION public.update_staff_schedule_color(
  p_user_id uuid,
  p_color text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin access required';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Employee ID is required';
  END IF;

  IF p_color IS NOT NULL AND p_color NOT IN (
    'slate_blue',
    'forest_teal',
    'warm_ochre',
    'muted_plum',
    'terracotta',
    'indigo',
    'olive_sage',
    'deep_rose'
  ) THEN
    RAISE EXCEPTION 'Invalid schedule color key';
  END IF;

  UPDATE public.profiles
  SET schedule_color = p_color,
      updated_at = now()
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee profile not found';
  END IF;
END;
$$;

-- 4. Execute permissions
REVOKE ALL ON FUNCTION public.get_staff_directory() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_staff_schedule_color(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_staff_directory() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_staff_schedule_color(uuid, text) TO authenticated;
