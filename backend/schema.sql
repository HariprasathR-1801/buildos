-- =====================================================================
-- BuildOS Database Schema (PostgreSQL 14+)
-- Run ONCE as the `postgres` superuser:
--   createdb -U postgres buildos
--   psql -U postgres -d buildos -f backend/schema.sql
--
-- Phase 1 actively uses: users, projects, project_members,
--   project_finance, daily_updates, photos_files, messages, activity_log.
-- Future-phase tables (Phases 2-4) are created now so the schema is
-- ready without breaking migrations later.
-- =====================================================================

-- 1. Core Users (Builder, Engineer, Client)
CREATE TABLE users (
  id            serial PRIMARY KEY,
  name          text NOT NULL,
  phone         text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('builder', 'engineer', 'client')),
  language      text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- 2. Projects (created by Builder)
CREATE TABLE projects (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  location    text NOT NULL DEFAULT '',
  builder_id  int NOT NULL REFERENCES users(id),
  start_date  date,
  end_date    date,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('planning', 'active', 'on_hold', 'completed')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 3. Project Members (assigned Engineers and Clients)
CREATE TABLE project_members (
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

-- 4. Project Finance (isolated table so Engineers & Clients can NEVER read budget/margins)
CREATE TABLE project_finance (
  project_id  int PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  budget      numeric(14, 2) NOT NULL DEFAULT 0 CHECK (budget >= 0),
  currency    text NOT NULL DEFAULT 'INR'
);

-- 5. Phases (Phase 2: Promise Tracker)
CREATE TABLE phases (
  id            serial PRIMARY KEY,
  project_id    int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name          text NOT NULL,
  planned_start date,
  planned_end   date,
  actual_end    date,
  progress_pct  int NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'delayed')),
  delay_reason  text CHECK (delay_reason IS NULL OR delay_reason IN ('rain', 'material', 'labour', 'other')),
  delay_note    text NOT NULL DEFAULT '',
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'delayed' OR delay_reason IN ('rain', 'material', 'labour', 'other'))
);

-- 6. Tasks (Phase 2: Daily site tasks)
CREATE TABLE tasks (
  id          serial PRIMARY KEY,
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  phase_id    int REFERENCES phases(id) ON DELETE SET NULL,
  assignee_id int REFERENCES users(id) ON DELETE SET NULL,
  title       text NOT NULL,
  due_date    date,
  done        boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 7. Daily Updates (Phase 1: Engineer posts progress notes + photos)
CREATE TABLE daily_updates (
  id          serial PRIMARY KEY,
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  author_id   int NOT NULL REFERENCES users(id),
  note        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 8. Photos & Files (Phase 1: linked to updates; geo-tag & timestamp ready)
CREATE TABLE photos_files (
  id            serial PRIMARY KEY,
  project_id    int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  update_id     int REFERENCES daily_updates(id) ON DELETE CASCADE,
  storage_key   text NOT NULL UNIQUE,
  original_name text NOT NULL DEFAULT '',
  mime_type     text NOT NULL DEFAULT 'image/jpeg',
  size_bytes    int NOT NULL DEFAULT 0,
  latitude      double precision,
  longitude     double precision,
  taken_at      timestamptz NOT NULL DEFAULT now()
);

-- 9. Materials (Phase 2: Stock tracking & supplier rate comparison)
CREATE TABLE materials (
  id                  serial PRIMARY KEY,
  project_id          int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name                text NOT NULL,
  quantity            numeric(12, 2) NOT NULL DEFAULT 0,
  unit                text NOT NULL DEFAULT 'units',
  rate                numeric(12, 2) NOT NULL DEFAULT 0,
  supplier            text NOT NULL DEFAULT '',
  low_stock_threshold numeric(12, 2) NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- 9b. Supplier Rates (Phase 2: Rate comparison - Builder only)
CREATE TABLE supplier_rates (
  id            serial PRIMARY KEY,
  project_id    int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  material_name text NOT NULL,
  supplier      text NOT NULL,
  unit          text NOT NULL DEFAULT 'units',
  rate          numeric(12, 2) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  contact_phone text NOT NULL DEFAULT '',
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- 10. Labour (Phase 2: Attendance & daily wages)
CREATE TABLE labour (
  id          serial PRIMARY KEY,
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  worker      text NOT NULL,
  role_trade  text NOT NULL DEFAULT '',
  work_date   date NOT NULL DEFAULT CURRENT_DATE,
  attendance  text NOT NULL DEFAULT 'present' CHECK (attendance IN ('present', 'half_day', 'absent')),
  daily_wage  numeric(10, 2) NOT NULL DEFAULT 0
);

-- 11. Payments & Invoices (Phase 3: Client milestone billing)
CREATE TABLE payments_invoices (
  id          serial PRIMARY KEY,
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone   text NOT NULL,
  amount      numeric(14, 2) NOT NULL DEFAULT 0,
  due_date    date,
  status      text NOT NULL DEFAULT 'due' CHECK (status IN ('due', 'paid', 'overdue')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 12. Approvals (Phase 3: Scope/cost change approvals with audit record)
CREATE TABLE approvals (
  id          serial PRIMARY KEY,
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title       text NOT NULL,
  description text NOT NULL DEFAULT '',
  cost_impact numeric(14, 2) NOT NULL DEFAULT 0,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by  int REFERENCES users(id),
  decided_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 13. Messages (Phase 1: Real-time chat for Builder, Engineer, Client)
CREATE TABLE messages (
  id          serial PRIMARY KEY,
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  author_id   int NOT NULL REFERENCES users(id),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 14. Issues (Phase 2: Site issue reporting & checklists)
CREATE TABLE issues (
  id          serial PRIMARY KEY,
  project_id  int NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  raised_by   int REFERENCES users(id),
  detail      text NOT NULL,
  severity    text NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high')),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 15. Activity Log (Audit trail - Builder sees all actions on their projects)
CREATE TABLE activity_log (
  id          serial PRIMARY KEY,
  project_id  int REFERENCES projects(id) ON DELETE CASCADE,
  user_id     int REFERENCES users(id),
  action      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 16. Notification Log (Phase 2: WhatsApp alerts audit - Builder only)
CREATE TABLE notification_log (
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

-- =====================================================================
-- Indexes for fast queries
-- =====================================================================
CREATE INDEX idx_projects_builder        ON projects(builder_id);
CREATE INDEX idx_members_user            ON project_members(user_id);
CREATE INDEX idx_updates_project_id      ON daily_updates(project_id, id DESC);
CREATE INDEX idx_photos_update_id        ON photos_files(update_id);
CREATE INDEX idx_photos_project_id       ON photos_files(project_id);
CREATE INDEX idx_messages_project_id     ON messages(project_id, id DESC);
CREATE INDEX idx_activity_project_id     ON activity_log(project_id, id DESC);
CREATE INDEX idx_tasks_project_id        ON tasks(project_id);
CREATE INDEX idx_phases_project_id       ON phases(project_id);

-- =====================================================================
-- Row-Level Security (RLS) Helpers
-- The backend sets `app.user_id` at the start of every DB transaction.
-- =====================================================================
CREATE OR REPLACE FUNCTION uid() RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::int
$$;

CREATE OR REPLACE FUNCTION my_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM users WHERE id = uid()
$$;

CREATE OR REPLACE FUNCTION is_builder(p int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM projects WHERE id = p AND builder_id = uid())
$$;

CREATE OR REPLACE FUNCTION is_member(p int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT is_builder(p)
      OR EXISTS (SELECT 1 FROM project_members WHERE project_id = p AND user_id = uid())
$$;

-- =====================================================================
-- RLS Policies on `projects`
-- =====================================================================
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;

CREATE POLICY projects_select ON projects
  FOR SELECT USING (builder_id = uid() OR is_member(id));

CREATE POLICY projects_insert ON projects
  FOR INSERT WITH CHECK (builder_id = uid() AND my_role() = 'builder');

CREATE POLICY projects_update ON projects
  FOR UPDATE USING (builder_id = uid()) WITH CHECK (builder_id = uid());

CREATE POLICY projects_delete ON projects
  FOR DELETE USING (builder_id = uid());

-- =====================================================================
-- RLS Policies on Project-Scoped Tables
-- =====================================================================
DO $$
DECLARE
  t text;
BEGIN
  -- Builder has full control over every table for their own projects
  FOREACH t IN ARRAY ARRAY[
    'project_members', 'project_finance', 'phases', 'tasks',
    'daily_updates', 'photos_files', 'messages', 'materials',
    'supplier_rates', 'labour', 'payments_invoices', 'approvals',
    'issues', 'activity_log', 'notification_log'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY builder_all ON %I USING (is_builder(project_id)) WITH CHECK (is_builder(project_id))',
      t
    );
  END LOOP;

  -- Assigned members (Engineer & Client) can read shared project records.
  -- Notice: project_finance, materials, labour, and activity_log are NOT here!
  FOREACH t IN ARRAY ARRAY[
    'project_members', 'phases', 'daily_updates', 'photos_files', 'messages', 'approvals'
  ] LOOP
    EXECUTE format('CREATE POLICY member_read ON %I FOR SELECT USING (is_member(project_id))', t);
  END LOOP;
END $$;

-- Role-specific read/write policies
CREATE POLICY client_bills ON payments_invoices
  FOR SELECT USING (is_member(project_id) AND my_role() = 'client');

CREATE POLICY staff_tasks ON tasks
  FOR SELECT USING (is_member(project_id) AND my_role() = 'engineer');

CREATE POLICY staff_issues ON issues
  FOR SELECT USING (is_member(project_id) AND my_role() = 'engineer');

CREATE POLICY engineer_post_update ON daily_updates
  FOR INSERT WITH CHECK (author_id = uid() AND is_member(project_id) AND my_role() = 'engineer');

CREATE POLICY engineer_post_photo ON photos_files
  FOR INSERT WITH CHECK (is_member(project_id) AND my_role() = 'engineer');

CREATE POLICY member_post_message ON messages
  FOR INSERT WITH CHECK (author_id = uid() AND is_member(project_id));

CREATE POLICY member_insert_activity ON activity_log
  FOR INSERT WITH CHECK (user_id = uid() AND is_member(project_id));

CREATE POLICY engineer_update_phase ON phases
  FOR UPDATE USING (is_member(project_id) AND my_role() = 'engineer')
  WITH CHECK (is_member(project_id) AND my_role() = 'engineer');

CREATE POLICY engineer_insert_notif ON notification_log
  FOR INSERT WITH CHECK (is_member(project_id) AND my_role() = 'engineer' AND event_type = 'phase_delayed');

-- =====================================================================
-- Limited Application Database Role
-- Change 'change_me' before running in production!
-- =====================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'buildos_app') THEN
    CREATE ROLE buildos_app LOGIN PASSWORD 'change_me';
  END IF;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO buildos_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO buildos_app;
EXCEPTION WHEN insufficient_privilege OR undefined_object THEN
  NULL;
END $$;
