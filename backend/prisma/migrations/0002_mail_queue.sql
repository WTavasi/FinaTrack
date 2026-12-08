-- ADR-0026: identity hands emails to integrations through this queue. Identity may only add
-- messages; integrations may only read and remove them. The payload is encrypted with the
-- Vault Transit key `queue-mail` (identity can only encrypt, integrations can only decrypt),
-- so the database never holds an email address or code in plaintext.
-- Must match prisma/schema.prisma.

CREATE SCHEMA queue AUTHORIZATION finatrack_owner;
REVOKE ALL ON SCHEMA queue FROM PUBLIC;

CREATE TABLE queue.mail_outbox (
  id         uuid PRIMARY KEY,
  payload    text NOT NULL CHECK (payload ~ '^vault:v[0-9]+:[A-Za-z0-9+/=]+$' AND length(payload) <= 32768),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX mail_outbox_created_at ON queue.mail_outbox (created_at);

-- Explicit grants only; no default privileges in this schema.
GRANT USAGE ON SCHEMA queue TO identity_svc, integrations_svc;
GRANT INSERT ON queue.mail_outbox TO identity_svc;
GRANT SELECT, DELETE ON queue.mail_outbox TO integrations_svc;
