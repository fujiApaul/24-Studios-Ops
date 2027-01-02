-- ============================================================================
-- 24 Studios Ops — Staff Profile Details, Self-Service RPC & Avatars Bucket
-- Migration: 0012_staff_profile_details.sql
-- ============================================================================
-- Additive migration (does NOT modify 0001–0011):
--   1. Adds nullable HR & self-service profile columns to public.profiles:
--      avatar_url, birthdate, hired_at, job_title, phone, address,
--      emergency_contact_name, emergency_contact_phone.
--   2. Adds SECURITY DEFINER RPC public.update_my_profile(...) so active users
--      can update ONLY their own allowed personal columns (never role,
--      daily_rate, is_active, hired_at, job_title, or email).
--   3. Provisions the public 'avatars' Storage bucket (2 MB cap, JPEG/PNG/WebP)
--      with idempotent folder-scoped RLS policies on storage.objects.
-- ============================================================================

-- 1. Nullable profile columns (idempotent)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS birthdate date,
  ADD COLUMN IF NOT EXISTS hired_at date,
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS emergency_contact_name text,
  ADD COLUMN IF NOT EXISTS emergency_contact_phone text;

-- 2. Self-service profile update RPC (restricted to calling user's personal fields)
CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_full_name text,
  p_birthdate date DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_emergency_contact_name text DEFAULT NULL,
  p_emergency_contact_phone text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL,
  p_clear_avatar boolean DEFAULT false
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.studio_today();
  v_name text := trim(COALESCE(p_full_name, ''));
  v_row public.profiles;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Unauthorized: active user required';
  END IF;

  IF length(v_name) = 0 THEN
    RAISE EXCEPTION 'Full name is required';
  END IF;

  IF length(v_name) > 120 THEN
    RAISE EXCEPTION 'Full name must be 120 characters or fewer';
  END IF;

  IF p_birthdate IS NOT NULL THEN
    IF p_birthdate > v_today THEN
      RAISE EXCEPTION 'Birthdate cannot be in the future';
    END IF;
    IF p_birthdate < (v_today - interval '100 years')::date THEN
      RAISE EXCEPTION 'Birthdate must be within the last 100 years';
    END IF;
  END IF;

  UPDATE public.profiles
  SET full_name = v_name,
      birthdate = p_birthdate,
      phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
      address = NULLIF(trim(COALESCE(p_address, '')), ''),
      emergency_contact_name = NULLIF(trim(COALESCE(p_emergency_contact_name, '')), ''),
      emergency_contact_phone = NULLIF(trim(COALESCE(p_emergency_contact_phone, '')), ''),
      avatar_url = CASE
        WHEN COALESCE(p_clear_avatar, false) THEN NULL
        WHEN NULLIF(trim(COALESCE(p_avatar_url, '')), '') IS NOT NULL THEN trim(p_avatar_url)
        ELSE avatar_url
      END,
      updated_at = now()
  WHERE id = v_uid
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_profile(text, date, text, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_profile(text, date, text, text, text, text, text, boolean) TO authenticated;

-- 3. Provision 'avatars' Storage bucket (idempotent)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 4. Folder-scoped RLS policies on storage.objects for 'avatars'
DROP POLICY IF EXISTS avatars_select ON storage.objects;
CREATE POLICY avatars_select ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS avatars_insert ON storage.objects;
CREATE POLICY avatars_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND public.is_active_user()
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS avatars_update ON storage.objects;
CREATE POLICY avatars_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.is_active_user()
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND public.is_active_user()
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );

DROP POLICY IF EXISTS avatars_delete ON storage.objects;
CREATE POLICY avatars_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.is_active_user()
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin()
    )
  );
