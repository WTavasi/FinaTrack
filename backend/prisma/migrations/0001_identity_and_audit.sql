-- ADR-0024: applied by dist/db/migrate.js as `migrator`, whose session role is the NOLOGIN
-- `finatrack_owner`, so every object below is owned by finatrack_owner. Runtime roles get
-- only the default privileges set in infra/postgres/init/10-zones.sh.
-- Must match prisma/schema.prisma. Foreign keys live here, not in the Prisma schema.

-- ---------------------------------------------------------------- identity (Z3)
CREATE TYPE identity."UserRole" AS ENUM ('owner', 'admin');
CREATE TYPE identity."UserStatus" AS ENUM ('pending_verification', 'active', 'pending_deletion');
CREATE TYPE identity."AttestationStatus" AS ENUM ('unavailable', 'attested', 'failed');

CREATE TABLE identity.users (
  id               uuid PRIMARY KEY,
  email            text NOT NULL,                       -- encrypted envelope
  email_lookup     text NOT NULL UNIQUE,                -- keyed hash
  preferred_name   text NOT NULL,                       -- encrypted envelope
  country          char(2) NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  locale           text NOT NULL CHECK (length(locale) BETWEEN 2 AND 35),
  display_currency char(3) NOT NULL CHECK (display_currency ~ '^[A-Z]{3}$'),
  role             identity."UserRole" NOT NULL DEFAULT 'owner',
  status           identity."UserStatus" NOT NULL DEFAULT 'pending_verification',
  created_at       timestamptz(3) NOT NULL DEFAULT now(),
  -- Encrypted columns must hold an envelope, never plaintext (ADR-0007).
  CONSTRAINT users_email_is_envelope CHECK (email LIKE '{"v":1,"suite":"fld-%'),
  CONSTRAINT users_name_is_envelope CHECK (preferred_name LIKE '{"v":1,"suite":"fld-%')
);

CREATE TABLE identity.password_credentials (
  user_id       uuid PRIMARY KEY REFERENCES identity.users (id) ON DELETE CASCADE,
  argon2id_hash text NOT NULL CHECK (argon2id_hash LIKE '$argon2id$%'),
  updated_at    timestamptz(3) NOT NULL
);

CREATE TABLE identity.totp_factors (
  user_id        uuid PRIMARY KEY REFERENCES identity.users (id) ON DELETE CASCADE,
  secret         text NOT NULL CHECK (secret LIKE '{"v":1,"suite":"fld-%'),
  last_used_step bigint,
  confirmed_at   timestamptz(3)
);

CREATE TABLE identity.recovery_codes (
  id        uuid PRIMARY KEY,
  user_id   uuid NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  used_at   timestamptz(3)
);
CREATE INDEX recovery_codes_user_id_idx ON identity.recovery_codes (user_id);

CREATE TABLE identity.devices (
  id                 uuid PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  public_key         text NOT NULL UNIQUE,
  name               text NOT NULL CHECK (name LIKE '{"v":1,"suite":"fld-%'),
  attestation_status identity."AttestationStatus" NOT NULL DEFAULT 'unavailable',
  created_at         timestamptz(3) NOT NULL DEFAULT now(),
  last_seen_at       timestamptz(3) NOT NULL DEFAULT now(),
  last_country       char(2) CHECK (last_country ~ '^[A-Z]{2}$'),
  revoked_at         timestamptz(3)
);
CREATE INDEX devices_user_id_idx ON identity.devices (user_id);

CREATE TABLE identity.sessions (
  token_hash       text PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  device_id        uuid NOT NULL REFERENCES identity.devices (id) ON DELETE CASCADE,
  aal              smallint NOT NULL CHECK (aal IN (1, 2)),
  authenticated_at timestamptz(3) NOT NULL,
  last_used_at     timestamptz(3) NOT NULL,
  expires_at       timestamptz(3) NOT NULL,
  revoked_at       timestamptz(3),
  CHECK (expires_at > authenticated_at)
);
CREATE INDEX sessions_user_id_idx ON identity.sessions (user_id);
CREATE INDEX sessions_device_id_idx ON identity.sessions (device_id);

CREATE TABLE identity.consents (
  id             uuid PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
  purpose        text NOT NULL CHECK (purpose ~ '^[a-z_]{1,64}$'),
  notice_version text NOT NULL CHECK (length(notice_version) BETWEEN 1 AND 32),
  granted        boolean NOT NULL,
  at             timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX consents_user_id_idx ON identity.consents (user_id);

-- ---------------------------------------------------------------- audit (Z5, ADR-0011)
CREATE TABLE audit.events (
  id               bigint PRIMARY KEY,
  actor_pseudonym  text CHECK (actor_pseudonym ~ '^[A-Za-z0-9_-]{43}$'),
  device_pseudonym text CHECK (device_pseudonym ~ '^[A-Za-z0-9_-]{43}$'),
  type             text NOT NULL CHECK (type ~ '^[a-z][a-z0-9_.]{0,63}$'),
  result           text NOT NULL CHECK (result IN ('success', 'failure', 'denied', 'error')),
  rule_id          text CHECK (rule_id ~ '^[a-z][a-z0-9_.-]{0,63}$'),
  request_id       text CHECK (request_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  country          char(2) CHECK (country ~ '^[A-Z]{2}$'),
  at               timestamptz(3) NOT NULL,
  prev_hash        text NOT NULL,
  hash             text NOT NULL UNIQUE
);

CREATE TABLE audit.checkpoints (
  id            bigserial PRIMARY KEY,
  last_event_id bigint NOT NULL REFERENCES audit.events (id),
  hash          text NOT NULL,
  signature     text NOT NULL,
  at            timestamptz(3) NOT NULL DEFAULT now()
);

-- Defence in depth for ADR-0011: audit_svc has no UPDATE/DELETE/TRUNCATE grant, and these
-- triggers refuse changes even from the owner role.
CREATE FUNCTION audit.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit records are append-only';
END;
$$;
CREATE TRIGGER events_append_only BEFORE UPDATE OR DELETE ON audit.events
  FOR EACH ROW EXECUTE FUNCTION audit.refuse_change();
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON audit.events
  FOR EACH STATEMENT EXECUTE FUNCTION audit.refuse_change();
CREATE TRIGGER checkpoints_append_only BEFORE UPDATE OR DELETE ON audit.checkpoints
  FOR EACH ROW EXECUTE FUNCTION audit.refuse_change();
CREATE TRIGGER checkpoints_no_truncate BEFORE TRUNCATE ON audit.checkpoints
  FOR EACH STATEMENT EXECUTE FUNCTION audit.refuse_change();
