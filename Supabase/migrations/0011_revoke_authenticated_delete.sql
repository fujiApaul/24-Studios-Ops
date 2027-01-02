-- ============================================================================
-- 24 Studios Ops — Defense-in-Depth: Revoke Authenticated DELETE & Hardening
-- Migration: 0011_revoke_authenticated_delete.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0010):
--   - Verified zero DELETE FROM statements exist in migrations 0001–0010
--     (only non-SECURITY DEFINER function is public.set_updated_at() trigger)
--     and zero Supabase client .delete() calls exist in src/.
--   - Revokes DELETE privilege from PUBLIC, anon, and authenticated on the 9
--     remaining admin-managed tables while keeping SELECT, INSERT, UPDATE
--     intact (payroll_adjustments already had DELETE revoked in 0008).
--   - Explicitly revokes EXECUTE on trigger function public.handle_new_auth_user()
--     from PUBLIC and anon so every SECURITY DEFINER function in 0001–0011
--     carries explicit revokes.
-- ============================================================================

REVOKE DELETE ON
  public.packages,
  public.addons,
  public.backdrops,
  public.promotions,
  public.shifts,
  public.time_logs,
  public.attendance_overrides,
  public.task_templates,
  public.tasks
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon;
