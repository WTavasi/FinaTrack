# ADR-0011, ADR-0024: audit-sink signs checkpoints and reads the public key to verify them.
# It cannot read or create any user's data key.
path "transit/sign/sig-audit-checkpoint" { capabilities = ["update"] }
path "transit/keys/sig-audit-checkpoint" { capabilities = ["read"] }
