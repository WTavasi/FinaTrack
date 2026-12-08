# ADR-0024: local development Vault with file storage, so keys survive a restart.
# Reachable only on the internal `data` network. TLS is added with hosting (§4.6).
storage "file" {
  path = "/vault/file"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = true
}

# The container has no IPC_LOCK capability (cap_drop: ALL).
disable_mlock = true
ui            = false
api_addr      = "http://172.31.3.22:8200"
