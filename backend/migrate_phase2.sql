-- =====================================================================
-- BuildOS Phase 2 Migration (idempotent / safe to run multiple times)
-- Run as postgres superuser:
--   psql -U postgres -d buildos -v ON_ERROR_STOP=1 -f backend/migrate_phase2.sql
-- =====================================================================

-- 1. Extend `phases` for Promise Tracker
ALTER TABLE phases ADD COLUMN IF NOT EXISTS actual_end   date;
ALTER TABLE phases ADD COLUMN IF NOT EXISTS progress_pct int NOT NULL DEFAULT 0;
ALTER TABLE phases ADD COLUMN IF NOT EXISTS delay_note   text NOT NULL DEFAULT '';
ALTER TABLE phases ADD COLUMN IF NOT EXISTS updated_at   timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'phases_progress_pct_check') THEN
    ALTER TABLE phases ADD CONSTRAINT phases_progress_pct_check CHECK (progress_pct BETWEEN 0 AND 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'phases_delay_reason_required_check') THEN
    ALTER TABLE phases ADD CONSTRAINT phases_delay_reason_required_check
      CHECK (status <> 'delayed' OR delay_reason IN ('rain', 'material', 'labour', 'other'));
  END IF;
END $$;

-- 2. Extend `materials` with low stock threshold
ALTER TABLE materials ADD COLUMN IF NOT EXISTS low_stock_threshold numeric(12, 2) NOT NULL DEFAULT 0;

-- 3. New table: `supplier_rates` (Builder only)
CREATE TABLE IF NOT EXISTS supplier_rates (
  id            serial PRIMARY KEY,
  project_id    int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  material_name text NOT NULL,
  supplier      text NOT NULL,
  unit          text NOT NULL DEFAULT 'units',
  rate          numeric(12, 2) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  contact_phone text NOT NULL DEFAULT '',
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- 4. Extend `labour` with attendance status
ALTER TABLE labour ADD COLUMN IF NOT EXISTS attendance text NOT NULL DEFAULT 'present';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'labour_attendance_check') THEN
    ALTER TABLE labour ADD CONSTRAINT labour_attendance_check
      CHECK (attendance IN ('present', 'half_day', 'absent'));
  END IF;
END $$;

-- 5. New table: `notification_log` (WhatsApp alert audit - Builder only)
CREATE TABLE IF NOT EXISTS notification_log (
  id              serial PRIMARY KEY,
  project_id      int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  event_type      text NOT NULL CHECK (event_type IN ('phase_delayed', 'budget_exceeded')),
  recipient_phone text NOT NULL DEFAULT '',
  message_body    text NOT NULL,
  channel         text NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp')),
  status          text NOT NULL DEFAULT 'skipped_disabled'
                  CHECK (status IN ('skipped_disabled', 'sent', 'failed')),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- 6. Indexes
CREATE INDEX IF NOT EXISTS idx_supplier_rates_project ON supplier_rates(project_id, material_name);
CREATE INDEX IF NOT EXISTS idx_labour_project_date    ON labour(project_id, work_date DESC);
CREATE INDEX IF NOT EXISTS idx_notif_project_id       ON notification_log(project_id, id DESC);

-- 7. Row-Level Security on new tables (Builder only!)
ALTER TABLE supplier_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_log ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'supplier_rates' AND policyname = 'builder_all'
  ) THEN
    CREATE POLICY builder_all ON supplier_rates
      USING (is_builder(project_id)) WITH CHECK (is_builder(project_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'notification_log' AND policyname = 'builder_all'
  ) THEN
    CREATE POLICY builder_all ON notification_log
      USING (is_builder(project_id)) WITH CHECK (is_builder(project_id));
  END IF;

  -- Allow Engineers to insert WhatsApp alert log rows when they mark a phase delayed
  -- (they still CANNOT read notification_log!)
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'notification_log' AND policyname = 'engineer_insert_notif'
  ) THEN
    CREATE POLICY engineer_insert_notif ON notification_log
      FOR INSERT WITH CHECK (is_member(project_id) AND my_role() = 'engineer' AND event_type = 'phase_delayed');
  END IF;

  -- Allow Engineers to update phase progress/delay status on assigned projects
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'phases' AND policyname = 'engineer_update_phase'
  ) THEN
    CREATE POLICY engineer_update_phase ON phases
      FOR UPDATE USING (is_member(project_id) AND my_role() = 'engineer')
      WITH CHECK (is_member(project_id) AND my_role() = 'engineer');
  END IF;
END $$;

-- 8. Grants for limited app role
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_rates, notification_log TO buildos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO buildos_app;
