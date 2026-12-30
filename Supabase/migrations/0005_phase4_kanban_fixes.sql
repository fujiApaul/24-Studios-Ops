-- ============================================================================
-- 24 Studios Ops — Phase 4: Hybrid Kanban Audit Columns, RLS & RPC Fixes
-- Migration: 0005_phase4_kanban_fixes.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0004):
--   1. Adds completed_by, archived_at, archived_by audit columns to public.tasks.
--   2. Fixes tasks_select RLS policy so completed shoot tasks stay visible in
--      the Completed Tasks Log and Daily Progress Strip for active staff
--      (orders & children keep can_read_order() isolation intact).
--   3. Updates move_task_status() with bidirectional shoot_stage <-> status sync,
--      completed_by stamping, and admin-only reopening of completed tasks.
--   4. Hardens spawn_daily_tasks() so deactivated default assignees fall back
--      to NULL (Unassigned) rather than stranding spawned routine cards.
--   5. Adds admin-only soft-archive RPC archive_task(p_task_id uuid).
-- ============================================================================

-- 1. Add audit columns to public.tasks
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS completed_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES public.profiles(id);

UPDATE public.tasks
SET completed_by = assignee_id
WHERE status = 'done'
  AND completed_by IS NULL
  AND assignee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_completed_by
  ON public.tasks (completed_by)
  WHERE status = 'done' AND is_archived = false AND completed_by IS NOT NULL;

-- 2. Fix tasks_select RLS policy (matches SPEC.md §4.3)
--    public.tasks exposes zero peso amounts, payment details, or daily_rate.
--    Financial isolation remains strictly enforced on orders & order_* tables
--    via public.can_read_order(order_id).
DROP POLICY IF EXISTS tasks_select ON public.tasks;
CREATE POLICY tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (public.is_active_user() AND is_archived = false)
  );

-- 3. Update move_task_status() with bidirectional shoot_stage sync,
--    completed_by stamping, and admin-only reopen guard.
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

  IF v_task.status = 'done' AND p_status <> 'done' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins may reopen completed tasks';
  END IF;

  IF v_task.task_type <> 'shoot' THEN
    IF p_shoot_stage IS NOT NULL THEN
      RAISE EXCEPTION 'Non-shoot tasks cannot have a shoot_stage';
    END IF;
    v_new_stage := NULL;
  ELSE
    IF p_shoot_stage IS NOT NULL THEN
      IF p_shoot_stage NOT IN ('queued', 'shooting', 'editing', 'printing_qa', 'ready_pickup') THEN
        RAISE EXCEPTION 'Invalid shoot_stage';
      END IF;
      v_new_stage := p_shoot_stage;
      IF p_status <> 'done' THEN
        v_new_status := CASE p_shoot_stage
          WHEN 'queued' THEN 'todo'
          WHEN 'ready_pickup' THEN 'ready_review'
          ELSE 'in_progress'
        END;
      END IF;
    ELSE
      -- Sync shoot_stage when dragging/moving across columns without explicit stage
      IF p_status = 'todo' THEN
        v_new_stage := 'queued';
      ELSIF p_status = 'in_progress' THEN
        v_new_stage := CASE
          WHEN v_task.shoot_stage IN ('shooting', 'editing', 'printing_qa') THEN v_task.shoot_stage
          ELSE 'shooting'
        END;
      ELSIF p_status = 'ready_review' THEN
        v_new_stage := 'ready_pickup';
      ELSE
        -- Keep final recorded shoot_stage when marking done
        v_new_stage := v_task.shoot_stage;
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
      completed_by = CASE
        WHEN v_new_status = 'done' THEN COALESCE(completed_by, auth.uid())
        ELSE NULL
      END,
      updated_at = now()
  WHERE id = p_task_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 4. Harden spawn_daily_tasks() so deactivated default assignees fall back to NULL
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
      p.id,
      'todo',
      tt.sort_order * 100,
      auth.uid()
    FROM public.task_templates tt
    LEFT JOIN public.profiles p
      ON p.id = tt.default_assignee_id
     AND p.is_active = true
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

-- 5. Admin-only soft-archive RPC (zero hard deletes)
CREATE OR REPLACE FUNCTION public.archive_task(
  p_task_id uuid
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

  UPDATE public.tasks
  SET is_archived = true,
      archived_at = now(),
      archived_by = auth.uid(),
      updated_at = now()
  WHERE id = p_task_id
    AND is_archived = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task not found or already archived';
  END IF;
END;
$$;

-- 6. Function Execute Permissions
REVOKE ALL ON FUNCTION public.move_task_status(uuid, text, int, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.spawn_daily_tasks(date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.archive_task(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.move_task_status(uuid, text, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spawn_daily_tasks(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.archive_task(uuid) TO authenticated;
