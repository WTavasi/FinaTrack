#!/bin/sh
# Generates local development secrets into infra/.secrets/ (git-ignored).
# Synthetic data only (DESIGN.md §11.5). Never reuse these anywhere else.
#
# Safe to re-run: existing secrets are kept, missing ones are created, and the Redis ACL
# files are rebuilt from the stored passwords. To rotate everything, delete infra/.secrets
# yourself, then run this script and `docker compose down -v`.
set -eu

cd "$(dirname "$0")/.."
DIR=.secrets

umask 077
mkdir -p "$DIR"

for name in postgres_superuser_password identity_db_password portfolio_db_password \
  integrations_db_password audit_db_password vault_dev_root_token \
  redis_identity_password redis_portfolio_password redis_integrations_password redis_healthcheck_password \
  edge_redis_gateway_password edge_redis_healthcheck_password; do
  if [ ! -s "$DIR/$name" ]; then
    openssl rand -hex 32 | tr -d '\n' > "$DIR/$name"
    echo "created $name"
  fi
done

# The default user is disabled AND given a random password that is never stored: protected
# mode stays on, and refuses all non-loopback clients if the default user has no password.
unusable() { openssl rand -hex 32 | tr -d '\n'; }

# Z3 Redis ACL (ADR-0008): no default user; one user per service, limited to its own key
# prefix, without admin or dangerous commands.
{
  echo "user default off >$(unusable) -@all"
  for svc in identity portfolio integrations; do
    echo "user $svc on >$(cat "$DIR/redis_${svc}_password") ~$svc:* &$svc:* +@all -@admin -@dangerous -@scripting"
  done
  echo "user healthcheck on >$(cat "$DIR/redis_healthcheck_password") -@all +ping"
} > "$DIR/redis_users.acl"

# Edge Redis ACL (ADR-0020): the gateway only, nonce and rate-limit keys, string and expiry
# commands only.
{
  echo "user default off >$(unusable) -@all"
  echo "user gateway on >$(cat "$DIR/edge_redis_gateway_password") ~nonce:* ~rl:* resetchannels -@all +set +get +incr +incrby +expire +pexpire +ttl +pttl +exists +del +ping"
  echo "user healthcheck on >$(cat "$DIR/edge_redis_healthcheck_password") -@all +ping +config|get"
} > "$DIR/edge_redis_users.acl"

# Files are read inside containers by non-root users through Docker secrets.
chmod 644 "$DIR"/*
echo "Development secrets are in infra/$DIR"
