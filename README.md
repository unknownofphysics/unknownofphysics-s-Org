# Unknown of Physics (UOP) — Course Platform

## Run Locally & Deploy with Supabase

**Prerequisites:** Node.js 20+

1. Install dependencies:
   `npm install`
2. Copy `.env.example` to `.env` and fill in your Supabase credentials (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) and optional SMTP credentials (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`).
3. Run the SQL schema in `supabase/schema.sql` inside your Supabase SQL Editor.
4. Start the development server:
   `npm run dev`
5. Build and run in production:
   `npm run build && npm start`
