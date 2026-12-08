import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE_KEY = 'finatrack:public-route';

/**
 * ADR-0010 / DESIGN.md P1: every route is denied unless it opts out explicitly.
 * Only unauthenticated, data-free endpoints (health) may be @Public().
 * Adding @Public() to anything else needs a review against DESIGN.md §6.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_ROUTE_KEY, true);
