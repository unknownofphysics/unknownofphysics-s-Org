-- Unknown Of Physics LMS — Idempotent Supabase PostgreSQL & Storage Schema
-- Run this script once in your Supabase Dashboard -> SQL Editor.

-- 1. Key-value state table backing all persistent LMS data, logos, courses, settings, students, exams, payments & auth config
CREATE TABLE IF NOT EXISTS public.uop_app_state (
  key TEXT PRIMARY KEY,
  value_text TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep updated_at current on every upsert
CREATE OR REPLACE FUNCTION public.uop_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_uop_app_state_updated_at ON public.uop_app_state;
CREATE TRIGGER trg_uop_app_state_updated_at
  BEFORE UPDATE ON public.uop_app_state
  FOR EACH ROW
  EXECUTE FUNCTION public.uop_set_updated_at();

-- Enable RLS so anon/public browser keys cannot read or mutate internal app state (service_role bypasses RLS safely on backend)
ALTER TABLE public.uop_app_state ENABLE ROW LEVEL SECURITY;

-- 2. Private storage bucket for uploaded logos, gallery photos, class PDFs, routines & media assets
INSERT INTO storage.buckets (id, name, public)
VALUES ('uop-media', 'uop-media', false)
ON CONFLICT (id) DO NOTHING;

-- 3. Dedicated Student Directory Table (ensures student profiles & rolls persist safely in Supabase)
CREATE TABLE IF NOT EXISTS public.students (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL UNIQUE,
  user_id TEXT,
  password_hash TEXT,
  otp_verified BOOLEAN NOT NULL DEFAULT true,
  verified_channel TEXT NOT NULL DEFAULT 'phone',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL DEFAULT '',
  father_name TEXT NOT NULL DEFAULT '',
  mother_name TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  blood_group TEXT NOT NULL DEFAULT '',
  parent_phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  institute TEXT NOT NULL DEFAULT '',
  student_class TEXT NOT NULL DEFAULT '',
  ssc_year TEXT NOT NULL DEFAULT '',
  hsc_year TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  locked_identity JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_student_id ON public.students (student_id);
CREATE INDEX IF NOT EXISTS idx_students_email ON public.students (email);
CREATE INDEX IF NOT EXISTS idx_students_phone ON public.students (phone);

DROP TRIGGER IF EXISTS trg_students_updated_at ON public.students;
CREATE TRIGGER trg_students_updated_at
  BEFORE UPDATE ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION public.uop_set_updated_at();

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

-- 4. Optional Supabase client tables used by enrollmentService.ts
CREATE TABLE IF NOT EXISTS public.enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  user_email TEXT,
  course_id TEXT NOT NULL,
  course_title TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, course_id)
);

ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own enrollments" ON public.enrollments;
CREATE POLICY "Users can view own enrollments"
  ON public.enrollments
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own enrollments" ON public.enrollments;
CREATE POLICY "Users can insert own enrollments"
  ON public.enrollments
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id TEXT NOT NULL,
  course_title TEXT,
  price TEXT,
  payment_method TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  sender_number TEXT NOT NULL,
  user_id UUID NOT NULL,
  user_name TEXT,
  user_email TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payment_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own payment requests" ON public.payment_requests;
CREATE POLICY "Users can view own payment requests"
  ON public.payment_requests
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own payment requests" ON public.payment_requests;
CREATE POLICY "Users can create own payment requests"
  ON public.payment_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);
