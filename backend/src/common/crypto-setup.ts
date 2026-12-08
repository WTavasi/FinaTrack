import { ConfigError } from './config/env';
import { configureCrypto, loadSuiteConfig, VaultClient, VaultKeyProvider } from '../security/crypto';

/**
 * ADR-0024: connects the crypto layer to Vault with this service's own AppRole. Services
 * that never call it keep the crypto layer in its fail-closed state.
 */
export function configureCryptoFromEnv(env: NodeJS.ProcessEnv = process.env): void {
  const address = env.VAULT_ADDR;
  if (!address) throw new ConfigError(['VAULT_ADDR']);
  const vault = new VaultClient({ address, credentialsDir: env.VAULT_CREDENTIALS_DIR ?? '/run/vault' });
  configureCrypto(new VaultKeyProvider(vault), loadSuiteConfig());
}
