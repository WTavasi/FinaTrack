import { readSecret } from './config/secrets';
import { configureServiceIdentity, type Service } from '../security/crypto';

/**
 * ADR-0026: loads this service's Ed25519 key (`svc_<name>_key`) and the public keys of the
 * services allowed to call it (`svc_<name>_pub`), all Docker secrets.
 */
export function configureServiceIdentityFromSecrets(self: Service, callers: readonly Service[], dir?: string): void {
  const file = (service: Service, kind: 'key' | 'pub') => `svc_${service.replace('-', '_')}_${kind}`;
  const trustedCallers: Partial<Record<Service, string>> = {};
  for (const caller of callers) trustedCallers[caller] = readSecret(file(caller, 'pub'), dir);
  configureServiceIdentity({ self, privateKeyPem: readSecret(file(self, 'key'), dir), trustedCallers });
}
