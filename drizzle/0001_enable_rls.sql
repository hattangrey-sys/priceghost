-- Deny by default. The app connects as the table owner (which bypasses RLS) and
-- authorises in code. If this database is hosted on Supabase, these tables would
-- otherwise be readable through its public REST API with the anon key.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
