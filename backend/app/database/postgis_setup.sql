-- Optional: PostgreSQL + PostGIS setup for SAFEWAY
-- The app creates its own tables on startup (SQLAlchemy). This script creates the
-- database/user and adds PostGIS geography columns + spatial indexes on top.
--
--   psql -U postgres -f backend/app/database/postgis_setup.sql
--   then set DATABASE_URL=postgresql+psycopg://safeway:safeway@localhost:5432/safeway
--   pip install "psycopg[binary]"
--   start the backend once (creates tables), then run the second half (after \c safeway).

CREATE USER safeway WITH PASSWORD 'safeway';
CREATE DATABASE safeway OWNER safeway;
\c safeway
CREATE EXTENSION IF NOT EXISTS postgis;

-- ===== run after the backend has started once and created the tables =====
-- Generated geography columns stay in sync with lat/lon automatically.
ALTER TABLE businesses           ADD COLUMN IF NOT EXISTS geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED;
ALTER TABLE emergency_facilities ADD COLUMN IF NOT EXISTS geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED;
ALTER TABLE streetlight_records  ADD COLUMN IF NOT EXISTS geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED;
ALTER TABLE surveillance_cameras ADD COLUMN IF NOT EXISTS geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED;
ALTER TABLE community_reports    ADD COLUMN IF NOT EXISTS geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED;
ALTER TABLE assistance_points    ADD COLUMN IF NOT EXISTS geog geography(Point, 4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography) STORED;

CREATE INDEX IF NOT EXISTS idx_businesses_geog  ON businesses USING GIST (geog);
CREATE INDEX IF NOT EXISTS idx_facilities_geog  ON emergency_facilities USING GIST (geog);
CREATE INDEX IF NOT EXISTS idx_lamps_geog       ON streetlight_records USING GIST (geog);
CREATE INDEX IF NOT EXISTS idx_cameras_geog     ON surveillance_cameras USING GIST (geog);
CREATE INDEX IF NOT EXISTS idx_reports_geog     ON community_reports USING GIST (geog);
CREATE INDEX IF NOT EXISTS idx_assistance_geog  ON assistance_points USING GIST (geog);

-- Example: facilities within 500 m of a point
-- SELECT name, category, ST_Distance(geog, ST_MakePoint(77.5946, 12.9716)::geography) AS m
-- FROM emergency_facilities WHERE ST_DWithin(geog, ST_MakePoint(77.5946, 12.9716)::geography, 500) ORDER BY m;
