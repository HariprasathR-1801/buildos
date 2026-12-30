-- =====================================================================
-- BuildOS Phase 4 Migration (idempotent / safe to run multiple times)
-- Run as postgres superuser:
--   psql -U postgres -d buildos -v ON_ERROR_STOP=1 -f backend/migrate_phase4.sql
-- =====================================================================

-- 1. Offline sync idempotency key on `daily_updates` (prevents duplicates on retry/sync)
ALTER TABLE daily_updates ADD COLUMN IF NOT EXISTS client_uuid text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_updates_client_uuid
  ON daily_updates(client_uuid)
  WHERE client_uuid IS NOT NULL;

-- 2. Weekly Client Summaries (simple language, ZERO cost details)
CREATE TABLE IF NOT EXISTS weekly_summaries (
  id            serial PRIMARY KEY,
  project_id    int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  week_start    date NOT NULL,
  week_end      date NOT NULL,
  language      text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta')),
  summary_text  text NOT NULL,
  highlights    jsonb NOT NULL DEFAULT '[]'::jsonb,
  generated_by  int REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_weekly_summaries_project
  ON weekly_summaries(project_id, id DESC);

-- 3. Row-Level Security on `weekly_summaries`
ALTER TABLE weekly_summaries ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'weekly_summaries' AND policyname = 'builder_all') THEN
    CREATE POLICY builder_all ON weekly_summaries
      USING (is_builder(project_id)) WITH CHECK (is_builder(project_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'weekly_summaries' AND policyname = 'member_read') THEN
    CREATE POLICY member_read ON weekly_summaries
      FOR SELECT USING (is_member(project_id));
  END IF;
END $$;

-- 4. Grants for limited app role
GRANT SELECT, INSERT, UPDATE, DELETE ON weekly_summaries TO buildos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO buildos_app;
