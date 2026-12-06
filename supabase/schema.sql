-- Unknown Of Physics LMS — Complete Idempotent Supabase PostgreSQL & Storage Schema
-- Run this script in Supabase Dashboard -> SQL Editor -> New Query -> Run

-- 1. Key-value state table backing LMS settings, OTP gateway config, exams, routines, coupons & auth state
CREATE TABLE IF NOT EXISTS public.uop_app_state (
  key TEXT PRIMARY KEY,
  value_text TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Shared trigger function to keep updated_at current on every update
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

ALTER TABLE public.uop_app_state ENABLE ROW LEVEL SECURITY;

-- 2. Private storage bucket for uploaded logos, gallery photos, class PDFs, routines, videos & book PDFs
INSERT INTO storage.buckets (id, name, public)
VALUES ('uop-media', 'uop-media', false)
ON CONFLICT (id) DO NOTHING;

-- 3. Dedicated Student Directory Table (ensures student profiles, parent numbers & rolls persist safely)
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

-- 4. Dedicated Admins Directory Table (mirrored alongside Supabase Auth users)
CREATE TABLE IF NOT EXISTS public.admins (
  email TEXT PRIMARY KEY,
  username TEXT NOT NULL DEFAULT 'admin',
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'FULL_ADMIN',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  approved BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_admins_updated_at ON public.admins;
CREATE TRIGGER trg_admins_updated_at
  BEFORE UPDATE ON public.admins
  FOR EACH ROW
  EXECUTE FUNCTION public.uop_set_updated_at();

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- 5. Book Shop Catalog Table (E-Books & Hard Copy Books organized by Class)
CREATE TABLE IF NOT EXISTS public.books (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  class_category TEXT NOT NULL DEFAULT 'HSC_SCIENCE',
  format_mode TEXT NOT NULL DEFAULT 'BOTH',
  original_price_bdt NUMERIC NOT NULL DEFAULT 0,
  price_bdt NUMERIC NOT NULL DEFAULT 0,
  discount_percent NUMERIC NOT NULL DEFAULT 0,
  delivery_fee_bdt NUMERIC NOT NULL DEFAULT 60,
  cover_image_url TEXT NOT NULL DEFAULT '',
  has_ebook_pdf BOOLEAN NOT NULL DEFAULT false,
  in_stock BOOLEAN NOT NULL DEFAULT true,
  stock_count INTEGER NOT NULL DEFAULT 100,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_books_class_category ON public.books (class_category);

DROP TRIGGER IF EXISTS trg_books_updated_at ON public.books;
CREATE TRIGGER trg_books_updated_at
  BEFORE UPDATE ON public.books
  FOR EACH ROW
  EXECUTE FUNCTION public.uop_set_updated_at();

ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;

-- 6. Book Orders & Courier Parcel Tracking Table
CREATE TABLE IF NOT EXISTS public.book_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  student_id TEXT NOT NULL DEFAULT '',
  book_id TEXT NOT NULL,
  book_title TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'HARD_COPY',
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price_bdt NUMERIC NOT NULL DEFAULT 0,
  discount_bdt NUMERIC NOT NULL DEFAULT 0,
  delivery_fee_bdt NUMERIC NOT NULL DEFAULT 0,
  total_payable_bdt NUMERIC NOT NULL DEFAULT 0,
  coupon_code TEXT,
  payment_method TEXT NOT NULL DEFAULT 'BKASH',
  payment_status TEXT NOT NULL DEFAULT 'PENDING',
  tracking_stage TEXT NOT NULL DEFAULT 'ORDER_PLACED',
  courier_name TEXT NOT NULL DEFAULT '',
  parcel_booking_number TEXT NOT NULL DEFAULT '',
  receiver_name TEXT NOT NULL DEFAULT '',
  receiver_phone TEXT NOT NULL DEFAULT '',
  delivery_address TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_book_orders_user_id ON public.book_orders (user_id);
CREATE INDEX IF NOT EXISTS idx_book_orders_book_id ON public.book_orders (book_id);

DROP TRIGGER IF EXISTS trg_book_orders_updated_at ON public.book_orders;
CREATE TRIGGER trg_book_orders_updated_at
  BEFORE UPDATE ON public.book_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.uop_set_updated_at();

ALTER TABLE public.book_orders ENABLE ROW LEVEL SECURITY;

-- 7. Optional Supabase client tables used by enrollmentService.ts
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
