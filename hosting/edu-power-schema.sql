-- Supabase/PostgreSQL setup for the education electricity module. Run once as the project owner.
-- Creates only new edupwr_* tables in schema atlas, owned by the site's login role, with RLS on
-- (no policies), like the atlas tables. No existing table is altered.
SET search_path = atlas;
CREATE TABLE IF NOT EXISTS edupwr_sources (
 id TEXT PRIMARY KEY NOT NULL,
 name TEXT NOT NULL,
 provider TEXT NOT NULL DEFAULT '',
 kind TEXT NOT NULL,
 trusted BIGINT NOT NULL DEFAULT 0,
 produced_on TEXT NOT NULL DEFAULT '',
 uploaded_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 uploaded_by TEXT NOT NULL,
 status TEXT NOT NULL,
 status_message TEXT NOT NULL DEFAULT '',
 file_name TEXT NOT NULL DEFAULT '',
 file_format TEXT NOT NULL DEFAULT '',
 file_size BIGINT NOT NULL DEFAULT 0,
 file_sha256 TEXT NOT NULL DEFAULT '',
 url TEXT NOT NULL DEFAULT '',
 note TEXT NOT NULL DEFAULT '',
 report TEXT NOT NULL DEFAULT '{}',
 replaces_id TEXT NOT NULL DEFAULT '',
 version BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS edupwr_files (
 source_id TEXT PRIMARY KEY NOT NULL,
 content TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS edupwr_observations (
 id TEXT PRIMARY KEY NOT NULL,
 source_id TEXT NOT NULL,
 row_ref TEXT NOT NULL DEFAULT '',
 institution_id TEXT NOT NULL DEFAULT '',
 raw_name TEXT NOT NULL DEFAULT '',
 raw_town TEXT NOT NULL DEFAULT '',
 raw_code TEXT NOT NULL DEFAULT '',
 match_method TEXT NOT NULL DEFAULT '',
 match_certain BIGINT NOT NULL DEFAULT 0,
 candidates TEXT NOT NULL DEFAULT '[]',
 field TEXT NOT NULL,
 value TEXT NOT NULL,
 basis TEXT NOT NULL DEFAULT 'reported',
 observed_on TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL,
 reason TEXT NOT NULL DEFAULT '',
 created_at BIGINT NOT NULL,
 decided_at BIGINT NOT NULL DEFAULT 0,
 decided_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS edupwr_obs_institution ON edupwr_observations (institution_id, field);
CREATE INDEX IF NOT EXISTS edupwr_obs_source ON edupwr_observations (source_id);
CREATE INDEX IF NOT EXISTS edupwr_obs_status ON edupwr_observations (status);
CREATE TABLE IF NOT EXISTS edupwr_projects (
 id TEXT PRIMARY KEY NOT NULL,
 institution_id TEXT NOT NULL UNIQUE,
 title TEXT NOT NULL,
 owner TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'active',
 payload TEXT NOT NULL,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 version BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS edupwr_barriers (
 id TEXT PRIMARY KEY NOT NULL,
 title TEXT NOT NULL,
 category TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 institutions TEXT NOT NULL DEFAULT '[]',
 responsible TEXT NOT NULL DEFAULT '',
 severity TEXT NOT NULL,
 opened_on TEXT NOT NULL DEFAULT '',
 target_on TEXT NOT NULL DEFAULT '',
 actions TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'open',
 impact_schedule TEXT NOT NULL DEFAULT '',
 impact_budget TEXT NOT NULL DEFAULT '',
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 version BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS edupwr_settings (
 key TEXT PRIMARY KEY NOT NULL,
 value TEXT NOT NULL,
 updated_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS edupwr_audit (
 id TEXT PRIMARY KEY NOT NULL,
 at BIGINT NOT NULL,
 actor TEXT NOT NULL,
 action TEXT NOT NULL,
 entity TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS edupwr_audit_at ON edupwr_audit (at);

DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='atlas' AND tablename LIKE 'edupwr\_%' LOOP
    EXECUTE format('ALTER TABLE atlas.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE atlas.%I OWNER TO atlas_app', t);
  END LOOP;
END $$;
