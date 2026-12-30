-- =====================================================================
-- BuildOS Phase 3 Migration (idempotent / safe to run multiple times)
-- Run as postgres superuser:
--   psql -U postgres -d buildos -v ON_ERROR_STOP=1 -f backend/migrate_phase3.sql
-- =====================================================================

-- 1. Editable Local Material Rates (Builder only)
CREATE TABLE IF NOT EXISTS local_rates (
  id          serial PRIMARY KEY,
  owner_id    int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_key    text NOT NULL,
  name        text NOT NULL,
  category    text NOT NULL DEFAULT 'material',
  unit        text NOT NULL DEFAULT 'units',
  rate        numeric(12, 2) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, item_key)
);

-- 2. AI Plans & Draft BOQ (always starts as 'draft' until Engineer approves)
CREATE TABLE IF NOT EXISTS plans_boq (
  id              serial PRIMARY KEY,
  project_id      int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_by      int NOT NULL REFERENCES users(id),
  prompt          text NOT NULL,
  requirements    jsonb NOT NULL DEFAULT '{}'::jsonb,
  boq_items       jsonb NOT NULL DEFAULT '[]'::jsonb,
  estimated_total numeric(14, 2) NOT NULL DEFAULT 0 CHECK (estimated_total >= 0),
  review_status   text NOT NULL DEFAULT 'draft'
                  CHECK (review_status IN ('draft', 'approved', 'changes_requested')),
  approved_by     int REFERENCES users(id),
  approved_at     timestamptz,
  review_note     text NOT NULL DEFAULT '',
  cad_2d_status   text NOT NULL DEFAULT 'not_configured',
  cad_3d_status   text NOT NULL DEFAULT 'not_configured',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- 3. Extend `approvals` for Client change approval audit record
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS requested_by  int REFERENCES users(id);
ALTER TABLE approvals ADD COLUMN IF NOT EXISTS decision_note text NOT NULL DEFAULT '';

-- 4. Extend `payments_invoices` for Milestone invoicing
ALTER TABLE payments_invoices ADD COLUMN IF NOT EXISTS invoice_number text NOT NULL DEFAULT '';
ALTER TABLE payments_invoices ADD COLUMN IF NOT EXISTS paid_at        timestamptz;
ALTER TABLE payments_invoices ADD COLUMN IF NOT EXISTS payment_note   text NOT NULL DEFAULT '';

-- 5. Document Locker
CREATE TABLE IF NOT EXISTS documents (
  id            serial PRIMARY KEY,
  project_id    int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  uploaded_by   int NOT NULL REFERENCES users(id),
  title         text NOT NULL,
  category      text NOT NULL DEFAULT 'other'
                CHECK (category IN ('plan', 'contract', 'permit', 'invoice', 'report', 'other')),
  storage_key   text NOT NULL UNIQUE,
  original_name text NOT NULL DEFAULT '',
  mime_type     text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes    int NOT NULL DEFAULT 0,
  visibility    text NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'builder_only')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- 6. Indexes
CREATE INDEX IF NOT EXISTS idx_local_rates_owner ON local_rates(owner_id);
CREATE INDEX IF NOT EXISTS idx_plans_project_id  ON plans_boq(project_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_docs_project_id   ON documents(project_id, id DESC);

-- 7. Row-Level Security
ALTER TABLE local_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans_boq ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  -- local_rates: Builder owns and manages only their own rate sheet
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'local_rates' AND policyname = 'owner_all') THEN
    CREATE POLICY owner_all ON local_rates
      USING (owner_id = uid() AND my_role() = 'builder')
      WITH CHECK (owner_id = uid() AND my_role() = 'builder');
  END IF;

  -- plans_boq: Builder full, Members read, Engineer update for approval/review
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'plans_boq' AND policyname = 'builder_all') THEN
    CREATE POLICY builder_all ON plans_boq
      USING (is_builder(project_id)) WITH CHECK (is_builder(project_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'plans_boq' AND policyname = 'member_read') THEN
    CREATE POLICY member_read ON plans_boq FOR SELECT USING (is_member(project_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'plans_boq' AND policyname = 'engineer_review') THEN
    CREATE POLICY engineer_review ON plans_boq
      FOR UPDATE USING (is_member(project_id) AND my_role() = 'engineer')
      WITH CHECK (is_member(project_id) AND my_role() = 'engineer');
  END IF;

  -- approvals: Client can update decision on their assigned project
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'approvals' AND policyname = 'client_decide') THEN
    CREATE POLICY client_decide ON approvals
      FOR UPDATE USING (is_member(project_id) AND my_role() = 'client')
      WITH CHECK (is_member(project_id) AND my_role() = 'client');
  END IF;

  -- documents: Builder full, Members read shared only, Engineer upload
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'documents' AND policyname = 'builder_all') THEN
    CREATE POLICY builder_all ON documents
      USING (is_builder(project_id)) WITH CHECK (is_builder(project_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'documents' AND policyname = 'member_read_shared') THEN
    CREATE POLICY member_read_shared ON documents
      FOR SELECT USING (is_member(project_id) AND visibility = 'shared');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'documents' AND policyname = 'engineer_upload_doc') THEN
    CREATE POLICY engineer_upload_doc ON documents
      FOR INSERT WITH CHECK (uploaded_by = uid() AND is_member(project_id) AND my_role() = 'engineer' AND visibility = 'shared');
  END IF;
END $$;

-- 8. Grants for limited app role
GRANT SELECT, INSERT, UPDATE, DELETE ON local_rates, plans_boq, documents TO buildos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO buildos_app;
