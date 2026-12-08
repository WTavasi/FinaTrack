# ADR-0024: identity creates, uses and shreds per-user data keys, and reads the global key.
path "transit/keys/owner-*"            { capabilities = ["create", "update", "delete"] }
path "transit/keys/owner-*/config"     { capabilities = ["update"] }
path "transit/datakey/wrapped/owner-*" { capabilities = ["update"] }
path "transit/decrypt/owner-*"         { capabilities = ["update"] }
path "kv/data/finatrack/deks/*"        { capabilities = ["create", "read"] }
path "kv/metadata/finatrack/deks/*"    { capabilities = ["delete"] }
path "transit/encrypt/queue-mail"       { capabilities = ["update"] } # ADR-0026: queue emails, never read them
