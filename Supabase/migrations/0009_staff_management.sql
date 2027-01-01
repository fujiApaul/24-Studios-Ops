-- ============================================================================
-- 24 Studios Ops — Staff Management: Admin Self-Lockout & Last-Admin Guard
-- Migration: 0009_staff_management.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0008):
--   - Audit confirmed public.profiles already has:
--       * profiles_self_select (id = auth.uid() OR public.is_admin())
--       * profiles_admin_update (is_admin() only; staff cannot escalate)
--       * zero DELETE privilege for authenticated users
--   - Adds a BEFORE UPDATE trigger guard preventing:
--       1. An authenticated Admin from demoting or deactivating themselves.
--       2. Demoting or deactivating the last remaining active Admin account.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_admin_profile_lockout()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND OLD.id = auth.uid()
     AND OLD.role = 'admin'
     AND (NEW.role <> 'admin' OR NEW.is_active = false) THEN
    RAISE EXCEPTION 'You cannot demote or deactivate your own admin account';
  END IF;

  IF OLD.role = 'admin'
     AND OLD.is_active = true
     AND (NEW.role <> 'admin' OR NEW.is_active = false) THEN
    PERFORM pg_advisory_xact_lock(hashtext('profiles_admin_lockout'));

    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.role = 'admin'
        AND p.is_active = true
        AND p.id <> OLD.id
    ) THEN
      RAISE EXCEPTION 'Cannot demote or deactivate the last active admin account';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_admin_profile_lockout ON public.profiles;
CREATE TRIGGER trg_guard_admin_profile_lockout
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_admin_profile_lockout();

REVOKE ALL ON FUNCTION public.guard_admin_profile_lockout() FROM PUBLIC, anon;
