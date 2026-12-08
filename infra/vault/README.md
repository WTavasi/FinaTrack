# Development Vault

`docker-compose.yml` runs Vault as a real server with file storage in the `vault-data` volume.
It holds synthetic data only.

The one-shot `vault-init` service runs on every `docker compose up`:

1. Initialises Vault the first time, keeping the unseal key and root token in the
   `vault-init` volume (development only; never copied anywhere else).
2. Unseals Vault.
3. Enables Transit, KV version 2 at `kv/` and AppRole.
4. Creates the `sig-audit-checkpoint` Ed25519 signing key, the `queue-mail` key and the
   `global` data key.
5. Writes the policies in `policies/` and one AppRole per service, and puts each service's
   `role_id` and `secret_id` in the `vault-creds` volume. Each service mounts only its own
   folder, read-only, at `/run/vault`. Services never see the root token.

| Service | Can |
| --- | --- |
| identity | Create, use and shred per-user data keys (`transit/keys/owner-*`, `kv/finatrack/deks/*`); encrypt queued emails (`queue-mail`) |
| audit-sink | Sign audit checkpoints and read their public key; nothing else |
| integrations | Decrypt queued emails (`queue-mail`); nothing else |

Vault is on the `data` network only and is not published on the host.
`infra/scripts/verify-zones.sh` checks what each service's identity can and cannot do.

To start again from nothing, `docker compose down -v` removes all volumes, including Vault's.
Production Vault (storage, unsealing, TLS, backups) is decided with hosting.
