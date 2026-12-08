#!/bin/sh
# ADR-0008: one schema and one least-privilege role per service. No service uses a superuser.
# Schemas are owned by a NOLOGIN owner role so runtime roles cannot drop or alter them.
set -eu

secret() { cat "/run/secrets/$1"; }

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v identity_pw="$(secret identity_db_password)" \
  -v portfolio_pw="$(secret portfolio_db_password)" \
  -v integrations_pw="$(secret integrations_db_password)" \
  -v audit_pw="$(secret audit_db_password)" \
  -v migrator_pw="$(secret migrator_db_password)" <<'SQL'
REVOKE ALL ON DATABASE finatrack FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

CREATE ROLE finatrack_owner NOLOGIN;

CREATE ROLE identity_svc     LOGIN PASSWORD :'identity_pw'     NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE portfolio_svc    LOGIN PASSWORD :'portfolio_pw'    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE integrations_svc LOGIN PASSWORD :'integrations_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE audit_svc        LOGIN PASSWORD :'audit_pw'        NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT CONNECT ON DATABASE finatrack TO identity_svc, portfolio_svc, integrations_svc, audit_svc;

-- ADR-0024: schema changes run as `migrator`, whose session role is the NOLOGIN owner, so
-- every table it creates belongs to finatrack_owner. Only the one-shot migrate service has
-- this password.
CREATE ROLE migrator LOGIN PASSWORD :'migrator_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT finatrack_owner TO migrator;
ALTER ROLE migrator SET role = 'finatrack_owner';
-- Migrations may add schemas (ADR-0026: queue). Only migrator can act as finatrack_owner.
GRANT CREATE ON DATABASE finatrack TO finatrack_owner;
GRANT CONNECT ON DATABASE finatrack TO migrator;

CREATE SCHEMA identity     AUTHORIZATION finatrack_owner;
CREATE SCHEMA portfolio    AUTHORIZATION finatrack_owner;
CREATE SCHEMA integrations AUTHORIZATION finatrack_owner;
CREATE SCHEMA audit        AUTHORIZATION finatrack_owner;
-- Migration bookkeeping; no runtime role has access.
CREATE SCHEMA meta         AUTHORIZATION finatrack_owner;

-- Each runtime role reaches only its own schema.
GRANT USAGE ON SCHEMA identity     TO identity_svc;
GRANT USAGE ON SCHEMA portfolio    TO portfolio_svc;
GRANT USAGE ON SCHEMA integrations TO integrations_svc;
GRANT USAGE ON SCHEMA audit        TO audit_svc;

ALTER DEFAULT PRIVILEGES FOR ROLE finatrack_owner IN SCHEMA identity
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO identity_svc;
ALTER DEFAULT PRIVILEGES FOR ROLE finatrack_owner IN SCHEMA portfolio
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO portfolio_svc;
ALTER DEFAULT PRIVILEGES FOR ROLE finatrack_owner IN SCHEMA integrations
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO integrations_svc;
-- ADR-0011: audit is append-only. SELECT is needed to read the previous hash for the chain;
-- UPDATE, DELETE and TRUNCATE are never granted.
ALTER DEFAULT PRIVILEGES FOR ROLE finatrack_owner IN SCHEMA audit
  GRANT SELECT, INSERT ON TABLES TO audit_svc;
ALTER DEFAULT PRIVILEGES FOR ROLE finatrack_owner IN SCHEMA identity, portfolio, integrations, audit
  GRANT USAGE ON SEQUENCES TO identity_svc, portfolio_svc, integrations_svc, audit_svc;
SQL
