-- ============================================================================
-- 24 Studios Ops — Studio Settings DB Constraint Guards
-- Migration: 0010_studio_settings_guards.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0009):
--   - Audit of public.studio_settings in 0001_init.sql confirmed RLS and
--     privileges are already strict:
--       * studio_settings_select: is_active_user()
--       * studio_settings_admin_update: is_admin() only
--       * authenticated has SELECT + UPDATE only (zero INSERT / DELETE)
--       * trg_studio_settings_updated_at maintains updated_at
--   - Hardens column CHECK constraints to block blank studio names, SLA hours
--     outside 1..168, zero half-day minimums, equal half/full thresholds, and
--     full-day minimums above 24 hours.
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'studio_settings_studio_name_nonempty'
      AND conrelid = 'public.studio_settings'::regclass
  ) THEN
    ALTER TABLE public.studio_settings
      ADD CONSTRAINT studio_settings_studio_name_nonempty
      CHECK (length(trim(studio_name)) > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'studio_settings_sla_hours_range'
      AND conrelid = 'public.studio_settings'::regclass
  ) THEN
    ALTER TABLE public.studio_settings
      ADD CONSTRAINT studio_settings_sla_hours_range
      CHECK (digital_delivery_sla_hours BETWEEN 1 AND 168);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'studio_settings_day_thresholds_valid'
      AND conrelid = 'public.studio_settings'::regclass
  ) THEN
    ALTER TABLE public.studio_settings
      ADD CONSTRAINT studio_settings_day_thresholds_valid
      CHECK (
        half_day_min_hours > 0
        AND full_day_min_hours > half_day_min_hours
        AND full_day_min_hours <= 24
      );
  END IF;
END
$$;
