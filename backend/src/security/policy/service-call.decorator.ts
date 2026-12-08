import { SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { AllowedCall, Service, ServiceTokenClaims } from '../crypto';

export const SERVICE_CALL_KEY = 'finatrack:service-call';

/**
 * ADR-0008: an internal route that only the named caller may use, for this one operation.
 * DefaultDenyGuard checks the `x-service-token` header against it.
 */
export const ServiceCall = (caller: Service, op: string): MethodDecorator =>
  SetMetadata(SERVICE_CALL_KEY, [{ caller, op }] satisfies AllowedCall[]);

const CLAIMS = Symbol('finatrack.serviceClaims');

type WithClaims = Request & { [CLAIMS]?: ServiceTokenClaims };

export function attachServiceClaims(req: Request, claims: ServiceTokenClaims): void {
  (req as WithClaims)[CLAIMS] = claims;
}

/** The verified claims of the calling service. Only set after DefaultDenyGuard allowed the call. */
export function serviceClaims(req: Request): ServiceTokenClaims {
  const claims = (req as WithClaims)[CLAIMS];
  if (!claims) throw new Error('service claims read on a route without @ServiceCall');
  return claims;
}
