# ADR-0026: integrations may only decrypt queued emails. It cannot encrypt with the mail key,
# read any data key or sign anything.
path "transit/decrypt/queue-mail" { capabilities = ["update"] }
