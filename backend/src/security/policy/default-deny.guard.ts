import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error';
import { type AllowedCall, checkServiceToken } from '../crypto';
import { DEVICE_SIGNED_KEY } from './device-signed.decorator';
import { PUBLIC_ROUTE_KEY } from './public.decorator';
import { attachServiceClaims, SERVICE_CALL_KEY } from './service-call.decorator';

/**
 * ADR-0010: fail closed. A route is reachable only if it declares how it is protected:
 *   @Public()        data-free endpoints (health)
 *   @ServiceCall()   internal routes: a valid service token for that caller and operation
 *   @DeviceSigned()  gateway routes: the device-signature guard attached by the decorator
 * Anything else, or any error while checking, is denied.
 */
@Injectable()
export class DefaultDenyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    let isPublic: unknown;
    let allowed: AllowedCall[] | undefined;
    let deviceSigned: unknown;
    try {
      isPublic = this.reflector.getAllAndOverride<unknown>(PUBLIC_ROUTE_KEY, targets);
      allowed = this.reflector.getAllAndOverride<AllowedCall[] | undefined>(SERVICE_CALL_KEY, targets);
      deviceSigned = this.reflector.getAllAndOverride<unknown>(DEVICE_SIGNED_KEY, targets);
    } catch {
      throw new AppError('unauthenticated', 'policy_metadata_unreadable');
    }
    if (isPublic === true) return true;
    // The route's own DeviceSignatureGuard decides; only the two declared modes count.
    if (deviceSigned === 'session' || deviceSigned === 'device-key') return true;

    if (Array.isArray(allowed) && allowed.length > 0) {
      const req = context.switchToHttp().getRequest<Request>();
      const token = req.headers['x-service-token'];
      if (typeof token !== 'string') throw new AppError('unauthenticated', 'service_token_missing');
      try {
        attachServiceClaims(req, checkServiceToken(token, allowed));
      } catch {
        throw new AppError('unauthenticated', 'service_token_invalid');
      }
      return true;
    }
    throw new AppError('unauthenticated', 'route_not_protected');
  }
}
