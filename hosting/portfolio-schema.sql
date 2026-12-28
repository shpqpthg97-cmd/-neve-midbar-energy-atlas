-- Supabase/PostgreSQL setup for the general projects module. Safe to run more than once.
-- Creates only new pmo_* tables in schema atlas, owned by the site's login role, with RLS on
-- (no policies), like the other atlas tables. No existing table is altered.
SET search_path = atlas;
CREATE TABLE IF NOT EXISTS pmo_topics (
 id TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL,
 icon TEXT NOT NULL,
 position BIGINT NOT NULL DEFAULT 0,
 archived BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pmo_projects (
 id TEXT PRIMARY KEY NOT NULL,
 topic_id TEXT NOT NULL REFERENCES pmo_topics(id),
 name TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 location TEXT NOT NULL DEFAULT '',
 owner TEXT NOT NULL DEFAULT '',
 partner TEXT NOT NULL DEFAULT '',
 stage TEXT NOT NULL DEFAULT 'idea',
 status TEXT NOT NULL DEFAULT 'active',
 priority TEXT NOT NULL DEFAULT 'normal',
 situation TEXT NOT NULL DEFAULT '',
 next_step TEXT NOT NULL DEFAULT '',
 start_on TEXT NOT NULL DEFAULT '',
 target TEXT NOT NULL DEFAULT '',
 finished_on TEXT NOT NULL DEFAULT '',
 budget BIGINT,
 spent BIGINT,
 funding TEXT NOT NULL DEFAULT '',
 archived BIGINT NOT NULL DEFAULT 0,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 version BIGINT NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS pmo_projects_topic ON pmo_projects (topic_id);
CREATE TABLE IF NOT EXISTS pmo_milestones (
 id TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL REFERENCES pmo_projects(id),
 title TEXT NOT NULL,
 owner TEXT NOT NULL DEFAULT '',
 due TEXT NOT NULL DEFAULT '',
 state TEXT NOT NULL DEFAULT 'open',
 done_on TEXT NOT NULL DEFAULT '',
 position BIGINT NOT NULL DEFAULT 0,
 created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS pmo_milestones_project ON pmo_milestones (project_id);
CREATE TABLE IF NOT EXISTS pmo_documents (
 id TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL REFERENCES pmo_projects(id),
 title TEXT NOT NULL,
 kind TEXT NOT NULL,
 file_name TEXT NOT NULL DEFAULT '',
 file_size BIGINT NOT NULL DEFAULT 0,
 url TEXT NOT NULL DEFAULT '',
 created_at BIGINT NOT NULL,
 created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pmo_documents_project ON pmo_documents (project_id);
CREATE TABLE IF NOT EXISTS pmo_files (
 document_id TEXT PRIMARY KEY NOT NULL REFERENCES pmo_documents(id),
 content BYTEA NOT NULL
);
CREATE TABLE IF NOT EXISTS pmo_notes (
 id TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL REFERENCES pmo_projects(id),
 body TEXT NOT NULL,
 pinned BIGINT NOT NULL DEFAULT 0,
 created_at BIGINT NOT NULL,
 created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pmo_notes_project ON pmo_notes (project_id);
CREATE TABLE IF NOT EXISTS pmo_risks (
 id TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL REFERENCES pmo_projects(id),
 title TEXT NOT NULL,
 level TEXT NOT NULL,
 owner TEXT NOT NULL DEFAULT '',
 action TEXT NOT NULL DEFAULT '',
 state TEXT NOT NULL DEFAULT 'open',
 created_at BIGINT NOT NULL,
 closed_at BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pmo_risks_project ON pmo_risks (project_id);
CREATE TABLE IF NOT EXISTS pmo_history (
 id TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL,
 at BIGINT NOT NULL,
 actor TEXT NOT NULL,
 text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pmo_history_project ON pmo_history (project_id, at);
INSERT INTO pmo_topics (id,name,icon,position) VALUES
 ('solar','סולארי ואגירה','sun',1),
 ('efficiency','התייעלות אנרגטית','leaf',2),
 ('pumps','תחנות שאיבה','droplets',3),
 ('generators','גנרטורים','fuel',4),
 ('gis','שדרוג GIS רשותי','map-pinned',5)
 ON CONFLICT(id) DO NOTHING;

DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='atlas' AND tablename LIKE 'pmo\_%' LOOP
    EXECUTE format('ALTER TABLE atlas.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE atlas.%I OWNER TO atlas_app', t);
  END LOOP;
END $$;
