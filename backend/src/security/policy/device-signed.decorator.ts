import { applyDecorators, type CanActivate, SetMetadata, type Type, UseGuards } from '@nestjs/common';

export const DEVICE_SIGNED_KEY = 'finatrack:device-signed';

/** Whether the route needs a session (signed in) or only a device key (sign-up, sign-in). */
export type DeviceSignedMode = 'session' | 'device-key';

/**
 * ADR-0004: a gateway route that every request must sign with the device key. The guard that
 * checks the signature, timestamp, nonce and (for `session`) the session is attached here,
 * in the same decorator, so the route can never be marked without being checked.
 */
export const DeviceSigned = (mode: DeviceSignedMode, guard: Type<CanActivate>): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(DEVICE_SIGNED_KEY, mode), UseGuards(guard));
