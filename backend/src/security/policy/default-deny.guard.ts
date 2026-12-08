import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '../../common/errors/app-error';
import { PUBLIC_ROUTE_KEY } from './public.decorator';

/**
 * ADR-0010: fail closed. Phase 0 has no authentication yet, so every route that is not
 * explicitly @Public() is denied. Phase 1 replaces the deny branch with session and
 * policy checks (DESIGN.md §6.1); any error in those checks must still end in a denial.
 */
@Injectable()
export class DefaultDenyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    let isPublic: unknown;
    try {
      isPublic = this.reflector.getAllAndOverride<unknown>(PUBLIC_ROUTE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
    } catch {
      // ADR-0010: a check that cannot complete denies.
      throw new AppError('unauthenticated', 'policy_metadata_unreadable');
    }
    if (isPublic === true) return true;
    throw new AppError('unauthenticated', 'no_authentication_in_phase_0');
  }
}
