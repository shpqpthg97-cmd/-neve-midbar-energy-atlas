-- Admin two-step sign-in + append-only activity log (applied to Supabase on 1.12.2026).
-- Additive only: existing tables keep their data. Run as the database owner (postgres), BEFORE deploying the code.
ALTER TABLE atlas.atlas_admin ADD COLUMN IF NOT EXISTS totp_secret text DEFAULT '' NOT NULL;
ALTER TABLE atlas.atlas_admin ADD COLUMN IF NOT EXISTS totp_pending text DEFAULT '' NOT NULL;
ALTER TABLE atlas.atlas_admin ADD COLUMN IF NOT EXISTS totp_last bigint DEFAULT 0 NOT NULL;

-- The log belongs to postgres, not to the site's login role: the site may add and read rows,
-- but cannot change or delete them.
CREATE TABLE IF NOT EXISTS atlas.atlas_audit_log (
 id text PRIMARY KEY NOT NULL,
 at bigint NOT NULL,
 actor_role text NOT NULL,
 actor_id text DEFAULT '' NOT NULL,
 actor_name text DEFAULT '' NOT NULL,
 ip text DEFAULT '' NOT NULL,
 action text NOT NULL,
 target text DEFAULT '' NOT NULL,
 outcome text NOT NULL,
 detail text DEFAULT '' NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_audit_log_at ON atlas.atlas_audit_log (at, id);
ALTER TABLE atlas.atlas_audit_log OWNER TO postgres;
ALTER TABLE atlas.atlas_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON atlas.atlas_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON atlas.atlas_audit_log TO atlas_app;
DROP POLICY IF EXISTS audit_insert ON atlas.atlas_audit_log;
DROP POLICY IF EXISTS audit_read ON atlas.atlas_audit_log;
CREATE POLICY audit_insert ON atlas.atlas_audit_log FOR INSERT TO atlas_app WITH CHECK (true);
CREATE POLICY audit_read ON atlas.atlas_audit_log FOR SELECT TO atlas_app USING (true);

-- Keep 24 months, then delete (runs as postgres).
SELECT cron.schedule('atlas-audit-retention', '30 3 * * *',
  $$DELETE FROM atlas.atlas_audit_log WHERE at < extract(epoch FROM now() - interval '24 months')$$);
